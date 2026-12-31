package workflow

import (
	"context"
	"encoding/json"
	"strings"

	"railmark/internal/automation/agent"
)

func (req AgentRequest) systemPrompt() string {
	if req.CodeMode {
		return "按本轮任务输出受限调用程序。禁止泄露凭据、源码全文或本机路径。"
	}
	return "按本轮任务输出结构化 JSON，禁止泄露凭据、源码全文或本机路径。"
}

// Use one boundary for ordinary runs and read-only branches. Only the host
// can attach the program marker and receipts from verified file operations.
func (req AgentRequest) runReply(ctx context.Context, files agent.Files,
	run func(context.Context, string, agent.Files) (string, error)) (string, error) {
	prompt := req.Prompt
	var mode agent.CodeMode
	if req.CodeMode {
		prompt += "\n" + agent.ReplyProgram
		files = mode.Files(files)
		ctx = agent.ProgramEvents(ctx)
	}
	text, err := run(ctx, prompt, files)
	if err != nil {
		return "", err
	}
	body := strings.TrimSpace(text)
	if req.CodeMode && !strings.HasPrefix(body, "{") && !strings.HasPrefix(body, "```") {
		return mode.Reply(body)
	}
	var old map[string]json.RawMessage
	legacy, err := structuredReply(body)
	if err != nil || json.Unmarshal([]byte(legacy), &old) != nil {
		return text, nil
	}
	if !req.CodeMode && old["codeMode"] == nil {
		return text, nil
	}
	delete(old, "codeMode")
	if req.CodeMode {
		old["evidence"], _ = json.Marshal(mode.Evidence())
	}
	data, err := json.Marshal(old)
	return string(data), err
}
