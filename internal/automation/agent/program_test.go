package agent

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"
)

func TestProgramReply(t *testing.T) {
	var mode CodeMode
	raw, err := mode.Reply(`questions([{"id":"Q1","question":"是否支持","topic":"支持范围","reconfirm":true,"options":["是","否"]},{"id":"Q2","question":"原因","when":{"id":"Q1","option":"否"}}])
finding("A","原句","问题")
cite("A","原句")
decision("C","Q1","条款")
acceptanceLink("C","Q1","验收")
recheck("F","新版原句","resolved","已落实")
correction("R2","修正")
task("T1","任务",["AC1"],[])
probe("AC1","场景","输入","预期","未实测")
output("条款\n正文")
passed(false)
results(["","未实测"])
reply("摘要",["待核对"]);`)
	if err != nil {
		t.Fatal(err)
	}
	var got map[string]any
	if err := json.Unmarshal([]byte(raw), &got); err != nil || got["codeMode"] != true ||
		got["summary"] != "摘要" || got["output"] != "条款\n正文" || got["passed"] != false || got["results"].([]any)[0] != "" {
		t.Fatal(raw, err)
	}
	for _, key := range []string{"findings", "citations", "decisions", "acceptanceLinks", "rechecks", "corrections", "tasks", "probes", "questions", "unverifiedItems"} {
		if len(got[key].([]any)) == 0 {
			t.Fatal(key)
		}
	}
	for _, bad := range []string{
		"reply(\"ok\",[])\nreply(\"ok\",[])", "reply(\"ok\",[])\npassed(true)", "passed(true)",
		"reply(\"ok\",[]); eval(\"test\")", "reply(\"ok\",[null])", "reply(\"ok\",null)", "reply(\"\",[])",
		"output(\"a\")\noutput(\"b\")\nreply(\"ok\",[])", "question(\"a\",[])\nquestions([])\nreply(\"ok\",[])",
		"questions([{\"id\":\"Q1\",\"id\":\"Q2\",\"question\":\"x\"}])\nreply(\"ok\",[])",
		"correction(\"abc\",\"text\")\nreply(\"ok\",[])", "evidence([\"fake\"])\nreply(\"ok\",[])",
		"read(\"file\")\nreply(\"ok\",[])", "reply(\"x\"+\"y\",[])", "reply(\"ok\",[]) // text",
		strings.Repeat("cite(\"id\",\"text\")\n", 100) + "reply(\"ok\",[])",
		"reply(\"" + strings.Repeat("x", maxProgram) + "\",[])",
	} {
		if _, err := mode.Reply(bad); err == nil {
			t.Errorf("invalid reply accepted: %.60s", bad)
		}
	}
}

func TestProgramFiles(t *testing.T) {
	for _, multi := range []bool{false, true} {
		var mode CodeMode
		calls := 0
		files := mode.Files(Files{
			Tools:     []Tool{{Name: "read_file"}, {Name: "find_files"}, {Name: "edit_file"}},
			MultiRepo: multi,
			Call: func(ctx context.Context, name string, raw json.RawMessage) (string, error) {
				calls++
				var args map[string]string
				_ = json.Unmarshal(raw, &args)
				if name == "find_files" {
					path := "1/a.go"
					if multi {
						path = "a.go"
					}
					return path + ":2: match", nil
				}
				if name != "read_file" {
					t.Fatal(name)
				}
				switch args["path"] {
				case "1/a.go":
					return "private source\nmatch\nend", nil
				case "1/large":
					return strings.Repeat("x", maxProgram), nil
				}
				return "", errors.New("outside")
			},
		})
		for _, bad := range []string{"read(\"1/a.go\")\nedit(\"x\")", "read(\"../x\")", "find(\".\",1)", strings.Repeat("follow(\"1/.\",\"x\")\n", 5)} {
			if _, err := files.Next(t.Context(), bad); err == nil || calls != 0 {
				t.Fatal(bad, err, calls)
			}
		}
		for _, bad := range []string{"read(\"1/a.go\")\nread(\"1/missing\")", "read(\"1/a.go\")\nread(\"1/large\")"} {
			if _, err := files.Next(t.Context(), bad); err == nil || len(mode.Evidence()) != 0 {
				t.Fatal(bad, err, mode.Evidence())
			}
		}
		out, err := files.Next(t.Context(), "follow(\"1/.\",\"match\")\ncheck(\"1/a.go\",\"absent\")")
		if err != nil || !strings.Contains(out, "private source") || !slices.Equal(mode.Evidence(), []string{"1/a.go:2"}) {
			t.Fatal(out, err, mode.Evidence())
		}
		if _, err := files.Invoke(t.Context(), "id", "edit_file", nil); err == nil {
			t.Fatal("edit permission granted")
		}
		for range 25 {
			if _, err := files.Next(t.Context(), "read(\"1/a.go\")"); err != nil {
				t.Fatal(err)
			}
		}
		if _, err := files.Next(t.Context(), "read(\"1/a.go\")"); err == nil {
			t.Fatal("unbounded reads")
		}
	}
}

func TestProgramEvents(t *testing.T) {
	var bus Bus
	base := WithEmitter(t.Context(), bus.Emitter(AgentEvent{}, nil))
	ctx := ProgramEvents(base)
	Delta(ctx, "id", "reply(\"private\",[])", "thinking")
	Send(ctx, "pi.control.ready", Payload{})
	Send(ctx, "tool.start", Payload{ToolName: inspectTool, ToolCallID: "call", Summary: "private"})
	Send(ctx, "tool.end", Payload{ToolName: inspectTool, ToolCallID: "call", Summary: "private"})
	Milestones(base, `{"summary":"reply(\"private\",[])","unverifiedItems":[]}`)
	events := bus.Since(0)
	if len(events) != 7 || events[0].Payload.MessageID != "id" || events[1].Payload.TurnID != "id" || events[2].Type != "pi.control.ready" {
		t.Fatal(events)
	}
	for _, ev := range events[3:5] {
		if ev.Payload.ToolCallID != "call" || ev.Payload.Summary != "" {
			t.Fatal(ev)
		}
	}
	for _, ev := range events {
		if ev.Visibility == VisibilityCloudMilestone && strings.Contains(ev.Payload.Text, "private") {
			t.Fatal(ev)
		}
	}
}
