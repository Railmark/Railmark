package bot

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"time"

	"railmark/internal/automation/agent"
	"railmark/internal/automation/cli"
	"railmark/internal/automation/direct"
	"railmark/internal/automation/evidence"
	"railmark/internal/automation/pi"
	"railmark/lib/i18n"
)

const workflowSchema = `{"type":"object","additionalProperties":false,"required":["output"],"properties":{"output":{"type":"string"}}}`

type Finding struct {
	ID      string `json:"id"`
	Verdict string `json:"verdict"`
	Reason  string `json:"reason"`
}
type WorkflowReply struct {
	Items    []OutputItem `json:"items,omitempty"`
	Output   string       `json:"output"`
	Findings []Finding    `json:"findings"`
}

const reviewSchema = `{"type":"object","additionalProperties":false,"required":["output","findings"],"properties":{"output":{"type":"string"},"findings":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["id","verdict","reason"],"properties":{"id":{"type":"string"},"verdict":{"type":"string","enum":["supported","failed","unverified"]},"reason":{"type":"string"}}}}}}`

func WorkflowDraft(ctx context.Context, configPath, provider, model, input string) (WorkflowReply, error) {
	if len(input) > 128*1024 || !json.Valid([]byte(input)) || (model != "" && !cli.ModelName.MatchString(model)) {
		return WorkflowReply{}, i18n.New("编排输入无效、超过 128 KiB 或模型名称无效")
	}
	var request struct {
		RequiredOutputs []string
		Intent          string
		Clauses         []struct{ ID string }
	}
	if json.Unmarshal([]byte(input), &request) != nil {
		return WorkflowReply{}, i18n.New("无效的编排输入")
	}
	schema, system := workflowSchema, evidence.WorkflowSystem(request.Intent)
	if len(system)+1+len(input) > evidence.NodeBudget {
		return WorkflowReply{}, i18n.New("最终编排请求超过节点预算")
	}
	var ids []string
	if request.Intent == "produce" {
		if len(request.RequiredOutputs) == 0 || len(request.RequiredOutputs) > 128 {
			return WorkflowReply{}, i18n.New("无效产物定义")
		}
		schema = outputSchema
	}
	if request.Intent == "verify_clauses" {
		schema = reviewSchema
		for _, c := range request.Clauses {
			ids = append(ids, c.ID)
		}
		if len(ids) == 0 {
			return WorkflowReply{}, i18n.New("缺少验收条款")
		}
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()
	var out []byte
	var err error
	switch provider {
	case "codex", "claude", "antigravity", "pi":
		home, _ := os.UserHomeDir()
		bin := provider
		if provider == "antigravity" {
			bin = "agy"
		}
		path := cli.FindCLI(bin, home)
		if path == "" {
			return WorkflowReply{}, i18n.New("本机未安装所选 CLI")
		}
		dir, e := os.MkdirTemp("", "railmark-workflow-")
		if e != nil {
			return WorkflowReply{}, e
		}
		defer os.RemoveAll(dir)
		prompt := system + "\n" + input
		if provider == "pi" {
			out, err = pi.Run(ctx, path, dir, model, "", prompt+"\n"+schema, agent.Files{})
		} else if provider == "antigravity" {
			out, err = cli.Antigravity(ctx, path, dir, model, prompt, schema)
		} else {
			out, err = cli.RunAgentModel(ctx, provider, dir, dir, prompt, schema, cli.AgentText, model)
		}
	case "grok", "api:openai", "api:anthropic", "api:gemini", "api:grok", "api:custom":
		resolved, e := direct.ResolveProvider(configPath, provider, model)
		if e != nil {
			return WorkflowReply{}, e
		}
		text, e := direct.Stream(ctx, resolved, system+"\n严格遵循 JSON Schema: "+schema, input, agent.Files{})
		if e != nil {
			return WorkflowReply{}, e
		}
		out, err = direct.ExtractJSONObject([]byte(text))
	default:
		return WorkflowReply{}, i18n.New("当前引擎暂不支持编排建议，可人工接管")
	}
	if ctx.Err() != nil {
		return WorkflowReply{}, cli.OperationError(ctx, "%s 编排节点", provider)
	}
	if err != nil {
		return WorkflowReply{}, err
	}
	if request.Intent == "produce" {
		return parseOutput(out, request.RequiredOutputs)
	}
	return parseWorkflowDraft(out, ids...)
}

func parseWorkflowDraft(out []byte, ids ...string) (WorkflowReply, error) {
	var reply WorkflowReply
	if json.Unmarshal(out, &reply) != nil || strings.TrimSpace(reply.Output) == "" {
		return WorkflowReply{}, i18n.New("Bot 输出为空或格式错误")
	}
	// Some structured-output runners wrap the prose in a second output object.
	var nested map[string]string
	if providerBody := strings.TrimSpace(reply.Output); strings.HasPrefix(providerBody, "{") && json.Unmarshal([]byte(providerBody), &nested) == nil && len(nested) == 1 && nested["output"] != "" {
		reply.Output = nested["output"]
	}
	reply.Output = strings.TrimSpace(reply.Output)
	if reply.Output == "" {
		return WorkflowReply{}, i18n.New("Bot 未返回正文")
	}
	invalid := i18n.New("验收结论缺项、重复或无法对应当前条款，请重试")
	expected := map[string]bool{}
	for _, id := range ids {
		expected[id] = true
	}
	if len(reply.Findings) != len(ids) {
		return WorkflowReply{}, invalid
	}
	for _, f := range reply.Findings {
		if f.ID == "" || !expected[f.ID] || strings.TrimSpace(f.Reason) == "" ||
			(f.Verdict != "supported" && f.Verdict != "failed" && f.Verdict != "unverified") {
			return WorkflowReply{}, invalid
		}
		delete(expected, f.ID)
	}
	if reply.Findings == nil {
		reply.Findings = []Finding{}
	}
	return reply, nil
}
