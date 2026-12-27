// Package consult implements desktop model execution. A nil team credential
// set is the only personal mode. Empty team credentials never fall back.
package consult

import (
	"context"
	"net/url"
	"os"
	"strings"

	"railmark/internal/automation/agent"
	"railmark/internal/automation/cli"
	"railmark/internal/automation/direct"
	"railmark/internal/automation/pi"
	"railmark/lib/i18n"
)

type Credentials map[string]string

func (keys Credentials) Validate() error {
	count := 0
	for name, value := range keys {
		if value == "" {
			continue
		}
		if len(value) > 4096 || strings.ContainsAny(value, "\r\n\x00") {
			return i18n.New("团队模型授权格式无效")
		}
		switch name {
		case "openai", "anthropic", "grok", "gemini", "custom":
			count++
		case "customBaseUrl":
		default:
			return i18n.New("不支持该团队模型提供商")
		}
	}
	if count == 0 {
		return i18n.New("请先设置团队专用授权")
	}
	if keys["custom"] != "" || keys["customBaseUrl"] != "" {
		u, err := url.Parse(keys["customBaseUrl"])
		if keys["custom"] == "" || err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil ||
			u.RawQuery != "" || u.Fragment != "" {
			return i18n.New("自定义模型需要专用授权和 HTTPS 地址")
		}
	}
	return nil
}

type Environment struct {
	Team       Credentials
	DirectPath string
}

func (e Environment) Engines() []string {
	engines := []string{}
	home, _ := os.UserHomeDir()
	for _, engine := range []string{"codex", "claude", "pi"} {
		if cli.FindCLI(engine, home) == "" {
			continue
		}
		if e.Team == nil || engine == "codex" && e.Team["openai"] != "" ||
			engine == "claude" && e.Team["anthropic"] != "" ||
			engine == "pi" && (e.Team["openai"]+e.Team["anthropic"]+e.Team["grok"]+e.Team["gemini"]) != "" {
			engines = append(engines, engine)
			if engine == "pi" && e.Team != nil {
				for _, provider := range []string{"openai", "anthropic", "google", "xai"} {
					if _, key := e.key(Engine{ID: "pi", Model: provider + "/probe"}); key != "" {
						engines = append(engines, "pi:"+provider)
					}
				}
			}
		}
	}
	for _, id := range []string{"grok", "custom"} {
		if _, err := e.provider(id, ""); err == nil {
			engines = append(engines, id)
		}
	}
	return engines
}

func (e Environment) provider(id, model string) (direct.ResolvedProvider, error) {
	if e.Team == nil {
		return direct.ResolveProvider(e.DirectPath, id, model)
	}
	spec, ok := direct.SpecByID(id)
	if !ok || e.Team[id] == "" || e.Team.Validate() != nil {
		return direct.ResolvedProvider{}, i18n.New("请先设置团队专用授权")
	}
	base := spec.DefaultBaseURL
	if id == "custom" {
		base = strings.TrimRight(e.Team["customBaseUrl"], "/")
	}
	return direct.ResolvedProvider{ID: id, Protocol: spec.Protocol, Label: spec.Label,
		APIKey: e.Team[id], BaseURL: base, Model: model}, nil
}

type Engine struct {
	ID, Model, Thinking string
}

func (e Environment) Check(engine Engine) error {
	if (e.Team != nil || engine.Model != "") && !cli.ModelName.MatchString(engine.Model) {
		return i18n.New("模型名称格式无效")
	}
	switch engine.ID {
	case "custom", "grok":
		_, err := e.provider(engine.ID, engine.Model)
		return err
	case "pi", "codex", "claude":
		home, _ := os.UserHomeDir()
		if cli.FindCLI(engine.ID, home) == "" {
			return i18n.New("未找到所选 CLI，请安装后重试")
		}
	default:
		return i18n.New("此引擎尚不支持隔离的只读咨询")
	}
	if e.Team != nil {
		_, key := e.key(engine)
		if key == "" || e.Team.Validate() != nil {
			return i18n.New("缺少团队模型授权或模型设置")
		}
	}
	return nil
}

func (e Environment) key(engine Engine) (string, string) {
	provider := engine.ID
	if provider == "pi" {
		var ok bool
		var name string
		if provider, name, ok = strings.Cut(engine.Model, "/"); !ok || name == "" {
			return "", ""
		}
	} else if provider == "codex" {
		provider = "openai"
	} else if provider == "claude" {
		provider = "anthropic"
	}
	switch provider {
	case "openai":
		return "OPENAI_API_KEY", e.Team["openai"]
	case "anthropic":
		return "ANTHROPIC_API_KEY", e.Team["anthropic"]
	case "google":
		return "GEMINI_API_KEY", e.Team["gemini"]
	case "xai":
		return "XAI_API_KEY", e.Team["grok"]
	}
	return "", ""
}

// Run allows collaboration to opt into its existing scoped, host-provided
// tools. Questions use an empty Files value and a single text-only turn.
func (e Environment) Run(ctx context.Context, engine Engine, system, prompt string, files agent.Files, question bool) (string, error) {
	if err := e.Check(engine); err != nil {
		return "", err
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	if question && (len(files.Tools) != 0 || files.Call != nil) {
		return "", i18n.New("评论咨询禁止使用工具")
	}
	if engine.ID == "custom" || engine.ID == "grok" {
		provider, err := e.provider(engine.ID, engine.Model)
		if err != nil {
			return "", err
		}
		agent.Started(ctx)
		if question {
			return direct.ReadOnlyStream(ctx, provider, system, prompt)
		}
		return direct.Stream(ctx, provider, system, prompt, files)
	}
	dir, err := os.MkdirTemp("", "railmark-inquiry-")
	if err != nil {
		return "", i18n.New("无法创建隔离的执行环境")
	}
	defer os.RemoveAll(dir)
	home, _ := os.UserHomeDir()
	binary := cli.FindCLI(engine.ID, home)
	if system != "" {
		prompt = system + "\n" + prompt
	}
	if engine.ID == "pi" {
		env := cli.CLIEnv(home)
		if e.Team != nil {
			name, key := e.key(engine)
			env, err = cli.IsolatedEnv(dir, name, key)
			if err != nil {
				return "", err
			}
		}
		out, err := pi.RunWithEnv(ctx, binary, dir, engine.Model, engine.Thinking, prompt, files, env)
		return string(out), err
	}
	prompt = files.Prompt(prompt)
	var out []byte
	for round := range 32 {
		if round > 0 {
			if err := agent.Continue(ctx); err != nil {
				return "", err
			}
		}
		if e.Team != nil {
			_, key := e.key(engine)
			out, err = cli.IsolatedText(ctx, engine.ID, binary, dir, engine.Model, prompt, key)
		} else {
			out, err = cli.Text(ctx, engine.ID, dir, engine.Model, prompt)
		}
		if err != nil || question {
			return string(out), err
		}
		next, err := files.Next(ctx, string(out))
		if err != nil || next == "" {
			return string(out), err
		}
		prompt += "\n" + string(out) + "\n" + next
		if len(prompt) > 2<<20 {
			return "", i18n.New("文件工具上下文超过上限")
		}
	}
	return "", i18n.New("文件工具调用超过轮次上限")
}
