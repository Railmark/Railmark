package agent

import (
	"encoding/json"
	"regexp"
)

const ReplyProgram = `本轮输出受限调用程序，按任务要求选择下列调用。每行一个，参数为 JSON 字面量，字符串内换行用 \n。最多 100 行、64 KiB。禁止代码块、表达式、注释及额外文字。
最后且仅一次 reply("摘要",["未核对项"])。其他调用可选且各一次。优先根据本轮指定的白名单作答。
主动咨询用 ask("targetId","问题")。提问用 question("问题",["选项"]) 或 questions([{"id":"Q1","question":"问题","options":["是","否"]}])，题单可含 why、multiple、dependsOn、when、topic、reconfirm。
文本字段用 output("正文")、replacement("替换段落")、scope("范围")、modules("模块")、contracts("契约")、rollback("回滚")、validation("验证")、environment("环境")。数组字段用 requirements(["需求"])、acceptance(["验收"])、mysqlChecks(["检查"])、results(["结果"])、defects(["缺陷"])。评审结论用 passed(true) 或 passed(false)。
以下调用可重复。finding("inputId","上游原句","问题建议")、cite("inputId","上游原句")、decision("cardId","questionId","落实条款原文")、acceptanceLink("cardId","questionId","验收原文")、recheck("findingId","新版原句","resolved或open或recurred","依据")、correction("R1","修正内容")、task("T1","任务",["AC1"],[])、probe("AC1","场景","输入","预期","实测或未实测")。证据由宿主提供。禁止输出源码、工具原文、绝对路径和凭据。`

var requirementID = regexp.MustCompile("^R[0-9]+$")

type rowSchema struct {
	key    string
	fields []string
}

var rows = map[string]rowSchema{
	"acceptanceLink": {"acceptanceLinks", []string{"cardId", "questionId", "clause"}},
	"finding":        {"findings", []string{"inputId", "quote", "text"}},
	"cite":           {"citations", []string{"inputId", "quote"}},
	"decision":       {"decisions", []string{"cardId", "questionId", "clause"}},
	"recheck":        {"rechecks", []string{"findingId", "quote", "status", "evidence"}},
	"correction":     {"corrections", []string{"id", "text"}},
	"task":           {"tasks", []string{"id", "text", "tags", "dependsOn"}},
	"probe":          {"probes", []string{"tag", "scenario", "input", "expected", "actual"}},
}

func (s rowSchema) appendTo(out map[string]any, args []any) bool {
	if s.key == "tasks" && len(args) == 5 {
		s.fields = append(s.fields, "targets")
	}
	if len(args) != len(s.fields) {
		return false
	}
	row := make(map[string]any, len(args))
	for i, field := range s.fields {
		if field == "tags" || field == "dependsOn" || field == "targets" {
			if !programList(args[i], false) {
				return false
			}
		} else if !programText(args[i]) {
			return false
		}
		row[field] = args[i]
	}
	if s.key == "corrections" && !requirementID.MatchString(row["id"].(string)) {
		return false
	}
	items, _ := out[s.key].([]map[string]any)
	if len(items) >= 50 {
		return false
	}
	out[s.key] = append(items, row)
	return true
}

func (call programCall) apply(out map[string]any) bool {
	if schema, ok := rows[call.name]; ok {
		return schema.appendTo(out, call.args)
	}
	if _, exists := out[call.name]; exists {
		return false
	}
	if call.name == "ask" {
		if len(call.args) != 2 || !programText(call.args[0]) || !programText(call.args[1]) {
			return false
		}
		out["ask"] = map[string]any{"targetId": call.args[0], "question": call.args[1]}
		return true
	}
	if call.name == "question" {
		if len(call.args) != 2 || out["questions"] != nil || !programText(call.args[0]) || !programList(call.args[1], false) {
			return false
		}
		out["question"], out["options"] = call.args[0], call.args[1]
		return true
	}
	if len(call.args) != 1 {
		return false
	}
	arg := call.args[0]
	var valid bool
	switch call.name {
	case "output", "replacement", "scope", "modules", "contracts", "rollback", "validation", "environment":
		valid = programText(arg)
	case "requirements", "acceptance", "defects", "mysqlChecks", "results":
		valid = programList(arg, call.name == "mysqlChecks" || call.name == "results")
	case "questions":
		valid = out["question"] == nil && validQuestions(arg)
	case "passed":
		_, valid = arg.(bool)
	}
	if valid {
		out[call.name] = arg
	}
	return valid
}

// JSON replies still pass through the existing structured reply checks.
func (mode *CodeMode) Reply(text string) (string, error) {
	calls, err := programCalls(text, 100)
	if err != nil {
		return "", err
	}
	last := calls[len(calls)-1]
	if last.name != "reply" || len(last.args) != 2 || !programText(last.args[0]) || !programList(last.args[1], false) {
		return "", invalidProgram()
	}
	out := map[string]any{"summary": last.args[0], "unverifiedItems": last.args[1], "codeMode": true, "evidence": mode.Evidence()}
	for _, call := range calls[:len(calls)-1] {
		if !call.apply(out) {
			return "", invalidProgram()
		}
	}
	data, err := json.Marshal(out)
	return string(data), err
}
