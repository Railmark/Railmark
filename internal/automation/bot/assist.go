package bot

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"railmark/internal/automation/cli"
	"railmark/internal/automation/direct"
)

type BotAssistRequest struct {
	Provider        string   `json:"provider"`
	ModelOverride   string   `json:"modelOverride"`
	Goal            string   `json:"goal"`
	CurrentName     string   `json:"currentName"`
	CurrentPrompt   string   `json:"currentPrompt"`
	AvailableSkills []string `json:"availableSkills"`
}

type BotDraft struct {
	DisplayName string   `json:"displayName"`
	BotRole     string   `json:"botRole"`
	RoleLabel   string   `json:"roleLabel"`
	BotEngine   string   `json:"botEngine"`
	TriggerMode string   `json:"triggerMode"`
	SkillIDs    []string `json:"skillIds"`
	BotPrompt   string   `json:"botPrompt"`
	Rationale   string   `json:"rationale"`
}

const botDraftSchema = `{"type":"object","additionalProperties":false,"required":["displayName","botRole","roleLabel","botEngine","triggerMode","skillIds","botPrompt","rationale"],"properties":{"displayName":{"type":"string"},"botRole":{"type":"string","enum":["planner","coder","verifier","custom"]},"roleLabel":{"type":"string"},"botEngine":{"type":"string","enum":["claude","codex","opencode","gemini","cursor","grok","custom"]},"triggerMode":{"type":"string","enum":["manual","auto"]},"skillIds":{"type":"array","items":{"type":"string"}},"botPrompt":{"type":"string"},"rationale":{"type":"string"}}}`

var (
	validBotRoles     = []string{"planner", "coder", "verifier", "custom"}
	validBotEngines   = []string{"claude", "codex", "opencode", "gemini", "antigravity", "cursor", "grok", "custom"}
	assistProviders   = []string{"claude", "codex", "opencode", "gemini", "antigravity"}
	botAssistDuration = 90 * time.Second
)

func GenerateBotDraft(ctx context.Context, req BotAssistRequest, report func(string)) (BotDraft, error) {
	return GenerateBotDraftWithDirect(ctx, req, "", report)
}

func GenerateBotDraftWithDirect(ctx context.Context, req BotAssistRequest, directConfigPath string, report func(string)) (BotDraft, error) {
	goal := strings.TrimSpace(req.Goal)
	if goal == "" || len(goal) > 4000 {
		return BotDraft{}, errors.New("请输入有效的 Bot 目标描述（最多 4000 字节）")
	}
	modelOverride := strings.TrimSpace(req.ModelOverride)
	if modelOverride != "" && !cli.ModelName.MatchString(modelOverride) {
		return BotDraft{}, errors.New("模型名称格式无效")
	}
	provider := strings.TrimSpace(req.Provider)
	prompt := buildBotAssistPrompt(req, goal)
	if strings.HasPrefix(provider, "api:") {
		return generateBotDraftDirect(ctx, directConfigPath, provider, modelOverride, prompt, req, report)
	}
	if !slices.Contains(assistProviders, provider) {
		return BotDraft{}, errors.New("所选执行引擎暂不支持本地 AI 辅助生成")
	}
	home, _ := os.UserHomeDir()
	binName := provider
	if provider == "antigravity" {
		binName = "agy"
	}
	cliPath := cli.FindCLI(binName, home)
	if cliPath == "" {
		return BotDraft{}, errors.New("未找到所选 CLI，请安装后重试")
	}
	state, err := os.MkdirTemp("", "railmark-bot-assist-")
	if err != nil {
		return BotDraft{}, errors.New("无法创建临时工作目录")
	}
	defer os.RemoveAll(state)
	workspace := filepath.Join(state, "workspace")
	if err := os.Mkdir(workspace, 0700); err != nil {
		return BotDraft{}, errors.New("无法创建临时工作目录")
	}
	if report != nil {
		report(fmt.Sprintf("正在调用本机 %s 生成 Bot 配置…", provider))
	}
	runCtx, cancel := context.WithTimeout(ctx, botAssistDuration)
	defer cancel()
	env := cli.CLIEnv(home)
	var out []byte
	switch provider {
	case "claude":
		out, err = runClaudeBotAssist(runCtx, cliPath, workspace, env, home, modelOverride, prompt)
	case "codex":
		out, err = runCodexBotAssist(runCtx, cliPath, state, env, modelOverride, prompt)
	case "opencode":
		args := []string{"run"}
		if modelOverride != "" {
			args = append(args, "-m", modelOverride)
		}
		out, err = cli.Command(runCtx, cliPath, workspace, env, nil, append(args, prompt)...)
	case "gemini", "antigravity":
		args := []string{}
		if modelOverride != "" {
			args = append(args, "-m", modelOverride)
		}
		out, err = cli.Command(runCtx, cliPath, workspace, env, nil, append(args, "-p", prompt)...)
	}
	if runCtx.Err() != nil {
		return BotDraft{}, cli.OperationError(runCtx, "CLI 生成 Bot 配置")
	}
	if err != nil {
		return BotDraft{}, err
	}
	jsonBytes, err := extractJSONObject(out)
	if err != nil {
		return BotDraft{}, errors.New("CLI 没有返回有效的 Bot 配置 JSON")
	}
	var draft BotDraft
	if json.Unmarshal(jsonBytes, &draft) != nil {
		return BotDraft{}, errors.New("CLI 返回的 Bot 配置解析失败")
	}
	return sanitizeBotDraft(draft, req)
}

func generateBotDraftDirect(ctx context.Context, configPath, provider, modelOverride, prompt string, req BotAssistRequest, report func(string)) (BotDraft, error) {
	resolved, err := direct.ResolveProvider(configPath, provider, modelOverride)
	if err != nil {
		return BotDraft{}, err
	}
	if report != nil {
		report(fmt.Sprintf("正在直连 %s（%s）生成 Bot 配置…", resolved.Label, resolved.Model))
	}
	runCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	out, err := direct.CompleteJSON(runCtx, resolved, "你是研发团队工作流与 AI Agent 配置专家。", prompt, botDraftSchema)
	if err != nil {
		return BotDraft{}, err
	}
	var draft BotDraft
	if json.Unmarshal(out, &draft) != nil {
		return BotDraft{}, errors.New("直连模型返回的 Bot 配置解析失败")
	}
	if req.Provider = resolved.ID; resolved.ID == "openai" {
		req.Provider = "codex"
	} else if resolved.ID == "anthropic" {
		req.Provider = "claude"
	}
	return sanitizeBotDraft(draft, req)
}

func buildBotAssistPrompt(req BotAssistRequest, goal string) string {
	payload, _ := json.Marshal(struct {
		Goal            string   `json:"goal"`
		CurrentName     string   `json:"currentName,omitempty"`
		CurrentPrompt   string   `json:"currentPrompt,omitempty"`
		AvailableSkills []string `json:"availableSkills"`
	}{
		Goal:            goal,
		CurrentName:     strings.TrimSpace(req.CurrentName),
		CurrentPrompt:   strings.TrimSpace(req.CurrentPrompt),
		AvailableSkills: req.AvailableSkills,
	})
	return `你是研发团队工作流与 AI Agent 配置专家。请根据输入 JSON 中的 goal、已有名称/规则以及 availableSkills，生成一份结构化 Bot 配置，仅输出符合以下字段的严格 JSON 对象，不要输出多余解释或 Markdown：
- displayName: 简洁中文 Bot 名称（如「前端 UI 精修 Bot」）
- botRole: 仅可为 planner / coder / verifier / custom
- roleLabel: 自由职责标签（2-12 个字，如「前端 UI 精修」「安全审计官」）
- botEngine: 建议引擎，仅可为 claude / codex / opencode / gemini / cursor / grok / custom
- triggerMode: manual 或 auto
- skillIds: 从 availableSkills 中挑选 0-3 个最匹配的 ID 数组
- botPrompt: 清晰、可执行的中文执行规则（包含输入上下文、输出交付物与禁止越权边界）
- rationale: 一句话说明推荐理由（<= 45 字）

输入 JSON：` + string(payload)
}

func runClaudeBotAssist(ctx context.Context, path, dir string, env []string, home, modelOverride, prompt string) ([]byte, error) {
	settings := cli.LoadClaudeSettings(home)
	for key, value := range settings.Env {
		env = cli.WithEnv(env, key, value)
	}
	model := settings.Model
	if modelOverride != "" {
		model = modelOverride
	}
	inline, err := json.Marshal(cli.ClaudeSettings{Model: model})
	if err != nil {
		return nil, errors.New("无法准备 Claude Code 模型配置")
	}
	args := []string{"--print", "--safe-mode", "--restricted", "--strict-mcp-config", "--no-session-persistence",
		"--permission-prompts", "none", "--permission-mode", "acceptEdits", "--settings", string(inline),
		"--tools", "", "--max-turns", "4", "--output-format", "json", "--json-schema", botDraftSchema}
	out, err := cli.Command(ctx, path, dir, env, strings.NewReader(prompt), args...)
	if err != nil {
		return nil, errors.New("Claude Code 生成失败，请检查 CLI 登录与模型配置")
	}
	var result struct {
		Type       string          `json:"type"`
		Subtype    string          `json:"subtype"`
		IsError    bool            `json:"is_error"`
		Structured json.RawMessage `json:"structured_output"`
		Result     string          `json:"result"`
	}
	if json.Unmarshal(out, &result) != nil || result.Type != "result" || result.Subtype != "success" || result.IsError {
		return nil, errors.New("Claude Code 没有成功返回结果")
	}
	if len(bytesTrimSpace(result.Structured)) > 0 {
		return result.Structured, nil
	}
	return []byte(result.Result), nil
}

func runCodexBotAssist(ctx context.Context, path, stateDir string, env []string, modelOverride, prompt string) ([]byte, error) {
	resultFile := filepath.Join(stateDir, "result.json")
	schemaFile := filepath.Join(stateDir, "schema.json")
	if err := os.WriteFile(schemaFile, []byte(botDraftSchema), 0600); err != nil {
		return nil, errors.New("无法准备 Codex 输出格式")
	}
	args := []string{"-a", "never", "--disable", "shell_tool", "--disable", "hooks", "--disable", "apps",
		"--disable", "in_app_browser", "--disable", "shell_snapshot", "-c", `web_search="disabled"`}
	if modelOverride != "" {
		args = append(args, "-c", "model="+strconv.Quote(modelOverride))
	}
	args = append(args, "exec", "--ignore-user-config", "--ignore-rules", "--ephemeral", "--skip-git-repo-check",
		"--sandbox", "read-only", "--output-last-message", resultFile, "--output-schema", schemaFile, "-")
	if _, err := cli.Command(ctx, path, stateDir, env, strings.NewReader(prompt), args...); err != nil {
		return nil, errors.New("Codex 生成失败，请检查 CLI 登录状态")
	}
	return cli.ReadModelFile(resultFile)
}

func sanitizeBotDraft(draft BotDraft, req BotAssistRequest) (BotDraft, error) {
	draft.DisplayName = strings.TrimSpace(draft.DisplayName)
	draft.RoleLabel = strings.TrimSpace(draft.RoleLabel)
	draft.BotPrompt = strings.TrimSpace(draft.BotPrompt)
	draft.Rationale = strings.TrimSpace(draft.Rationale)
	if draft.DisplayName == "" || draft.BotPrompt == "" {
		return BotDraft{}, errors.New("CLI 返回的 Bot 名称或规则为空")
	}
	if !slices.Contains(validBotRoles, draft.BotRole) {
		draft.BotRole = "custom"
	}
	if !slices.Contains(validBotEngines, draft.BotEngine) {
		if slices.Contains(validBotEngines, req.Provider) {
			draft.BotEngine = req.Provider
		} else {
			draft.BotEngine = "claude"
		}
	}
	if draft.TriggerMode != "auto" {
		draft.TriggerMode = "manual"
	}
	allowed := make(map[string]struct{}, len(req.AvailableSkills))
	for _, id := range req.AvailableSkills {
		allowed[id] = struct{}{}
	}
	seen := make(map[string]struct{})
	skills := make([]string, 0, 3)
	for _, id := range draft.SkillIDs {
		if _, ok := allowed[id]; !ok {
			continue
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		skills = append(skills, id)
		if len(skills) >= 3 {
			break
		}
	}
	draft.SkillIDs = skills
	return draft, nil
}

func bytesTrimSpace(raw []byte) []byte {
	return []byte(strings.TrimSpace(string(raw)))
}
