package cli

import (
	"context"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"railmark/lib/i18n"
)

const MaxDocument = 512 << 10

type Provider struct {
	ID            string `json:"id"`
	Available     bool   `json:"available"`
	Model         string `json:"model"`
	CustomGateway bool   `json:"customGateway"`
}

type Capabilities struct {
	DingTalk  bool       `json:"dingTalk"`
	Ego       bool       `json:"ego"`
	Providers []Provider `json:"providers"`
}

type ClaudeSettings struct {
	Model string            `json:"model,omitempty"`
	Env   map[string]string `json:"env,omitempty"`
}

var ModelName = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.:/@+\[\]-]{0,127}$`)

func Detect() Capabilities {
	home, _ := os.UserHomeDir()
	settings := LoadClaudeSettings(home)
	model := settings.Model
	if !ModelName.MatchString(model) {
		model = ""
	}
	return Capabilities{
		DingTalk: FindCLI("dws", home) != "",
		Ego:      FindCLI("ego-browser", home) != "",
		Providers: []Provider{
			{ID: "codex", Available: FindCLI("codex", home) != ""},
			{ID: "claude", Available: FindCLI("claude", home) != "", Model: model,
				CustomGateway: settings.Env["ANTHROPIC_BASE_URL"] != ""},
		},
	}
}

func LoadClaudeSettings(home string) ClaudeSettings {
	configDir := os.Getenv("CLAUDE_CONFIG_DIR")
	if configDir == "" {
		configDir = filepath.Join(home, ".claude")
	}
	var user ClaudeSettings
	if file, err := os.Open(filepath.Join(configDir, "settings.json")); err == nil {
		defer file.Close()
		data, err := io.ReadAll(io.LimitReader(file, 1<<20))
		if err == nil {
			_ = json.Unmarshal(data, &user)
		}
	}
	// The restricted runner loads only model and transport settings from the user config.
	settings := ClaudeSettings{Model: user.Model, Env: make(map[string]string)}
	for _, key := range []string{"ANTHROPIC_BASE_URL", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_MODEL",
		"ANTHROPIC_DEFAULT_OPUS_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_HAIKU_MODEL",
		"CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY"} {
		if value := os.Getenv(key); value != "" {
			settings.Env[key] = value
		} else if value := user.Env[key]; value != "" {
			settings.Env[key] = value
		}
	}
	if model := settings.Env["ANTHROPIC_MODEL"]; model != "" {
		settings.Model = model
	}
	return settings
}

type AgentMode int

const (
	AgentText AgentMode = iota // 只处理提示词里的资料，不开放工具
	AgentEdit                  // 只能用 Railmark 文件工具修改任务副本
	AgentWeb                   // 可联网，并可使用用户在 CLI 中配置的 MCP 工具读取链接
)

func RunAgent(ctx context.Context, provider, dir, stateDir, prompt, schema string, mode AgentMode) ([]byte, error) {
	return RunAgentModel(ctx, provider, dir, stateDir, prompt, schema, mode, "")
}

func RunAgentModel(ctx context.Context, provider, dir, stateDir, prompt, schema string, mode AgentMode, model string) ([]byte, error) {
	if model != "" && !ModelName.MatchString(model) {
		return nil, i18n.New("模型名称格式无效")
	}
	if provider != "codex" && provider != "claude" {
		return nil, i18n.New("请选择 Codex 或 Claude Code")
	}
	home, _ := os.UserHomeDir()
	path := FindCLI(provider, home)
	if path == "" {
		return nil, i18n.New("未找到所选 CLI，请安装后重试")
	}
	env := CLIEnv(home)
	var result []byte
	var err error
	if provider == "codex" {
		result, err = runCodex(ctx, path, dir, stateDir, env, prompt, schema, mode, model)
	} else {
		result, err = runClaude(ctx, path, dir, env, home, prompt, schema, mode, model)
	}
	if ctx.Err() != nil {
		return nil, OperationError(ctx, "CLI 任务")
	}
	if err != nil {
		return nil, err
	}
	return result, nil
}

func runCodex(ctx context.Context, path, dir, stateDir string, env []string, prompt, schema string, mode AgentMode, model string) ([]byte, error) {
	resultFile := filepath.Join(stateDir, "result.json")
	args := []string{"-a", "never", "--disable", "shell_tool", "--disable", "hooks", "--disable", "apps",
		"--disable", "in_app_browser", "--disable", "shell_snapshot", "-c", `web_search="disabled"`}
	if mode == AgentWeb {
		// 读取链接：保留用户 config.toml 里的 MCP 服务器、应用和浏览器，开启联网搜索；仍关闭 shell 和 hooks。
		args = []string{"-a", "never", "--disable", "shell_tool", "--disable", "hooks", "--disable", "shell_snapshot",
			"-c", `web_search="live"`}
	}
	if mode == AgentEdit {
		binary, err := os.Executable()
		if err != nil {
			return nil, i18n.New("无法启动 Codex 文件工具")
		}
		args = append(args, "-c", "mcp_servers.railmark_files={command="+strconv.Quote(binary)+
			",args=[\"--railmark-automation-files\","+strconv.Quote(dir)+`],required=true,default_tools_approval_mode="approve"}`)
	}
	if model != "" {
		args = append(args, "-c", "model="+strconv.Quote(model))
	}
	args = append(args, "exec", "--json")
	if mode != AgentWeb {
		args = append(args, "--ignore-user-config")
	}
	args = append(args, "--ignore-rules", "--ephemeral", "--skip-git-repo-check",
		"--sandbox", "read-only", "--output-last-message", resultFile)
	if schema != "" {
		schemaFile := filepath.Join(stateDir, "schema.json")
		if err := os.WriteFile(schemaFile, []byte(schema), 0600); err != nil {
			return nil, i18n.New("无法准备 Codex 输出格式")
		}
		args = append(args, "--output-schema", schemaFile)
	}
	stream := cliStream{ctx: ctx, provider: "codex", model: model}
	diagnostic, err := CommandLines(ctx, path, stateDir, env, strings.NewReader(prompt), stream.consume, append(args, "-")...)
	if err != nil {
		if len(stream.failure) > 0 {
			diagnostic = append(append(diagnostic, '\n'), stream.failure...)
		}
		return nil, ProviderFailure(ctx, "Codex", diagnostic)
	}
	return ReadModelFile(resultFile)
}

func runClaude(ctx context.Context, path, dir string, env []string, home, prompt, schema string, mode AgentMode, model string) ([]byte, error) {
	return claudeWithSettings(ctx, path, dir, env, LoadClaudeSettings(home), prompt, schema, mode, model)
}

func claudeWithSettings(ctx context.Context, path, dir string, env []string, settings ClaudeSettings, prompt, schema string, mode AgentMode, model string) ([]byte, error) {
	for key, value := range settings.Env {
		env = WithEnv(env, key, value)
	}
	if model != "" {
		settings.Model = model
	}
	inline, err := json.Marshal(ClaudeSettings{Model: settings.Model})
	if err != nil {
		return nil, i18n.New("无法准备 Claude Code 模型配置")
	}
	tools := ""
	if mode == AgentEdit {
		tools = "Read,Grep,Glob,Edit,Write"
	}
	args := []string{"--print", "--safe-mode", "--restricted", "--strict-mcp-config", "--no-session-persistence",
		"--permission-prompts", "none", "--permission-mode", "acceptEdits", "--settings", string(inline),
		"--tools", tools, "--max-turns", "32", "--output-format", "stream-json", "--verbose", "--include-partial-messages"}
	if mode == AgentWeb {
		// 读取链接：加载用户的设置和 MCP 服务器，内置工具只开放 WebFetch、WebSearch。
		// MCP 工具沿用用户 permissions.allow 的放行规则；没人应答权限，未放行的调用直接拒绝。
		args = []string{"--print", "--no-session-persistence", "--permission-prompts", "none",
			"--allowedTools", "WebFetch,WebSearch", "--settings", string(inline),
			"--tools", "WebFetch,WebSearch", "--max-turns", "32", "--output-format", "stream-json", "--verbose", "--include-partial-messages"}
	}
	if schema != "" {
		args = append(args, "--json-schema", schema)
	}
	stream := cliStream{ctx: ctx, provider: "claude", model: model}
	_, err = CommandLines(ctx, path, dir, env, strings.NewReader(prompt), stream.consume, args...)
	out := stream.final
	if err != nil {
		return nil, i18n.New("Claude Code 执行失败，请检查 CLI 登录、模型配置和版本")
	}
	var result struct {
		Type       string          `json:"type"`
		Subtype    string          `json:"subtype"`
		IsError    bool            `json:"is_error"`
		Structured json.RawMessage `json:"structured_output"`
		Result     string          `json:"result"`
	}
	if json.Unmarshal(out, &result) != nil || result.Type != "result" || result.Subtype != "success" || result.IsError {
		return nil, i18n.New("Claude Code 没有成功返回结果，请检查登录和模型配置")
	}
	if schema != "" {
		return result.Structured, nil
	}
	return []byte(result.Result), nil
}

func ReadModelFile(path string) ([]byte, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, i18n.New("Codex 没有返回结果")
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, MaxOutput+1))
	if err != nil || len(data) > MaxOutput {
		return nil, i18n.New("无法读取 Codex 结果或结果过大")
	}
	return data, nil
}
