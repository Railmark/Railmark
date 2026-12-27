package cli

import (
	"context"
	"encoding/json"
	"os"
	"strings"

	"railmark/lib/i18n"
)

func Text(ctx context.Context, provider, dir, model, prompt string) ([]byte, error) {
	return text(ctx, provider, dir, model, prompt, false)
}

func ProgramText(ctx context.Context, provider, dir, model, prompt string) ([]byte, error) {
	return text(ctx, provider, dir, model, prompt, true)
}

func text(ctx context.Context, provider, dir, model, prompt string, program bool) ([]byte, error) {
	if provider == "claude" || provider == "codex" {
		return RunAgentModel(ctx, provider, dir, dir, prompt, "", AgentText, model)
	}
	home, _ := os.UserHomeDir()
	bin := provider
	if provider == "antigravity" {
		bin = "agy"
	}
	path := FindCLI(bin, home)
	if path == "" {
		return nil, i18n.New("未找到所选 CLI，请安装后重试")
	}
	if provider == "antigravity" {
		if program {
			prompt += "\n将本轮所有调用原样写入 JSON 对象的 program 字符串字段，按行分隔。"
			schema := `{"type":"object","properties":{"program":{"type":"string"}},"required":["program"],"additionalProperties":false}`
			out, err := Antigravity(ctx, path, dir, model, prompt, schema)
			if err != nil {
				return nil, err
			}
			var wrapped map[string]string
			if json.Unmarshal(out, &wrapped) == nil && len(wrapped) == 1 && wrapped["program"] != "" {
				return []byte(wrapped["program"]), nil
			}
			return out, nil
		}
		return Antigravity(ctx, path, dir, model, prompt, `{"type":"object"}`)
	}
	env := CLIEnv(home)
	var args []string
	switch provider {
	case "gemini":
		args = []string{"--sandbox", "--output-format", "stream-json", "--prompt", ""}
	case "opencode":
		args = []string{"run", "--format", "json"}
		env = WithEnv(env, "OPENCODE_PERMISSION", `{"*":"deny"}`)
		env = WithEnv(env, "OPENCODE_DISABLE_DEFAULT_PLUGINS", "true")
	case "cursor":
		args = []string{"--print", "--output-format", "stream-json", "--stream-partial-output", "--mode", "ask"}
	default:
		return nil, i18n.New("无法识别执行引擎")
	}
	if model != "" {
		args = append(args, "--model", model)
	}
	stream := cliStream{ctx: ctx, provider: provider, model: model}
	diag, err := CommandLines(ctx, path, dir, env, strings.NewReader(prompt), stream.consume, args...)
	if err != nil {
		return nil, ProviderFailure(ctx, provider, diag)
	}
	if len(stream.final) > 0 {
		var result struct {
			Status, Result string
			IsError        bool `json:"is_error"`
		}
		if json.Unmarshal(stream.final, &result) != nil || result.IsError || result.Status == "error" {
			return nil, i18n.New("CLI 未完成任务")
		}
		if result.Result != "" {
			return []byte(result.Result), nil
		}
	}
	if stream.text.Len() == 0 {
		return nil, i18n.New("CLI 未返回内容")
	}
	return []byte(stream.text.String()), nil
}
