package bot

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"railmark/internal/testcli"
	"strings"
	"testing"
)

func TestDetectBotRunnersSanitizesGatewayAndReadsModels(t *testing.T) {
	home := t.TempDir()
	bin := t.TempDir()
	for _, name := range []string{"claude", "codex", "opencode", "agy"} {
		writeExecScript(t, filepath.Join(bin, name), "#!/bin/sh\nexit 0\n")
	}

	claudeDir := filepath.Join(home, ".claude")
	if err := os.MkdirAll(claudeDir, 0700); err != nil {
		t.Fatal(err)
	}
	claudeCfg := `{"model":"deepseek-chat","env":{"ANTHROPIC_BASE_URL":"https://user:secret@api.deepseek.com/anthropic?k=1","ANTHROPIC_AUTH_TOKEN":"sk-secret"}}`
	if err := os.WriteFile(filepath.Join(claudeDir, "settings.json"), []byte(claudeCfg), 0600); err != nil {
		t.Fatal(err)
	}

	codexDir := filepath.Join(home, ".codex")
	if err := os.MkdirAll(codexDir, 0700); err != nil {
		t.Fatal(err)
	}
	codexCfg := "model = \"gpt-5.4\"\nbase_url = \"https://token123@gateway.codex.local/v1\"\n"
	if err := os.WriteFile(filepath.Join(codexDir, "config.toml"), []byte(codexCfg), 0600); err != nil {
		t.Fatal(err)
	}

	openCodeDir := filepath.Join(home, ".config", "opencode")
	if err := os.MkdirAll(openCodeDir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(openCodeDir, "opencode.json"), []byte(`{"model":"openrouter/qwen3-coder"}`), 0600); err != nil {
		t.Fatal(err)
	}

	agyDir := filepath.Join(home, ".gemini", "antigravity-cli")
	if err := os.MkdirAll(agyDir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(agyDir, "settings.json"), []byte(`{"model":"gemini-3-pro"}`), 0600); err != nil {
		t.Fatal(err)
	}

	testcli.Home(t, home)
	t.Setenv("PATH", bin)
	t.Setenv("CLAUDE_CONFIG_DIR", "")
	t.Setenv("CODEX_HOME", "")
	t.Setenv("ANTHROPIC_BASE_URL", "")
	t.Setenv("ANTHROPIC_MODEL", "")
	t.Setenv("OPENAI_BASE_URL", "")

	runners := DetectBotRunners()
	byID := make(map[string]BotRunnerInfo, len(runners))
	for _, item := range runners {
		byID[item.ID] = item
	}

	raw, _ := json.Marshal(runners)
	if strings.Contains(string(raw), "sk-secret") || strings.Contains(string(raw), "user:secret") || strings.Contains(string(raw), "token123") {
		t.Fatalf("runner output leaked secret: %s", string(raw))
	}

	claude := byID["claude"]
	if !claude.Available || !claude.CanAssist || claude.DetectedModel != "deepseek-chat" || !claude.CustomGateway || claude.GatewayHost != "api.deepseek.com" {
		t.Fatalf("unexpected claude runner: %+v", claude)
	}
	codex := byID["codex"]
	if !codex.Available || codex.DetectedModel != "gpt-5.4" || !codex.CustomGateway || codex.GatewayHost != "gateway.codex.local" {
		t.Fatalf("unexpected codex runner: %+v", codex)
	}
	opencode := byID["opencode"]
	if !opencode.Available || opencode.DetectedModel != "openrouter/qwen3-coder" {
		t.Fatalf("unexpected opencode runner: %+v", opencode)
	}
	agy := byID["antigravity"]
	if !agy.Available || !agy.CanAssist || agy.DetectedModel != "gemini-3-pro" {
		t.Fatalf("unexpected antigravity runner: %+v", agy)
	}
	if byID["cursor"].Available || byID["cursor"].CanAssist {
		t.Fatalf("expected cursor unavailable without binary: %+v", byID["cursor"])
	}
}

func TestGenerateBotDraftSupportsClaudeOpenCodeAndSanitizes(t *testing.T) {
	home := t.TempDir()
	bin := t.TempDir()
	argsLog := filepath.Join(t.TempDir(), "opencode.args")

	claudeScript := `#!/bin/sh
set -eu
cat >/dev/null
printf '%s' '{"type":"result","subtype":"success","is_error":false,"structured_output":{"displayName":"前端 UI 精修 Bot","botRole":"invalid-role","roleLabel":"前端 UI 精修","botEngine":"bogus","triggerMode":"auto","skillIds":["oil-ui","unknown-skill","tdd","oil-ui","grill-me","to-prd"],"botPrompt":"遵循 Design System 并检查亮暗对比度。","rationale":"适合视觉与动效精修"}}'
`
	opencodeScript := "#!/bin/sh\nset -eu\nprintf '%s\\n' \"$@\" > \"" + argsLog + "\"\nprintf '%s\\n' '```json'\nprintf '%s\\n' '{\"displayName\":\"架构规划 Bot\",\"botRole\":\"planner\",\"roleLabel\":\"架构拆解\",\"botEngine\":\"opencode\",\"triggerMode\":\"manual\",\"skillIds\":[\"grill-me\"],\"botPrompt\":\"先澄清需求边界再拆解子任务。\",\"rationale\":\"先追问再拆解\"}'\nprintf '%s\\n' '```'\n"
	writeExecScript(t, filepath.Join(bin, "claude"), claudeScript)
	writeExecScript(t, filepath.Join(bin, "opencode"), opencodeScript)

	testcli.Home(t, home)
	t.Setenv("PATH", bin)

	if _, err := GenerateBotDraft(context.Background(), BotAssistRequest{
		Provider:      "claude",
		ModelOverride: "bad model; rm -rf",
		Goal:          "前端精修",
	}, nil); err == nil {
		t.Fatal("expected invalid modelOverride error")
	}

	var stages []string
	draft, err := GenerateBotDraft(context.Background(), BotAssistRequest{
		Provider:        "claude",
		ModelOverride:   "claude-sonnet-4-5",
		Goal:            "打造前端 UI 与动效精修 Bot",
		AvailableSkills: []string{"oil-ui", "grill-me", "to-prd", "tdd"},
	}, func(msg string) { stages = append(stages, msg) })
	if err != nil {
		t.Fatalf("claude GenerateBotDraft failed: %v", err)
	}
	if draft.BotRole != "custom" || draft.BotEngine != "claude" || draft.TriggerMode != "auto" {
		t.Fatalf("unexpected sanitized enums: %+v", draft)
	}
	if len(draft.SkillIDs) != 3 || draft.SkillIDs[0] != "oil-ui" || draft.SkillIDs[1] != "tdd" || draft.SkillIDs[2] != "grill-me" {
		t.Fatalf("unexpected skill filtering: %v", draft.SkillIDs)
	}
	if len(stages) == 0 {
		t.Fatal("expected progress callback")
	}

	ocDraft, err := GenerateBotDraft(context.Background(), BotAssistRequest{
		Provider:        "opencode",
		ModelOverride:   "deepseek/deepseek-chat",
		Goal:            "需求拆解助手",
		AvailableSkills: []string{"grill-me"},
	}, nil)
	if err != nil {
		t.Fatalf("opencode GenerateBotDraft failed: %v", err)
	}
	if ocDraft.DisplayName != "架构规划 Bot" || ocDraft.BotEngine != "opencode" {
		t.Fatalf("unexpected opencode draft: %+v", ocDraft)
	}
	logged, err := os.ReadFile(argsLog)
	if err != nil || !strings.Contains(string(logged), "-m\ndeepseek/deepseek-chat") {
		t.Fatalf("expected opencode -m flag, got: %q, err=%v", string(logged), err)
	}
}

func writeExecScript(t *testing.T, path, content string) {
	t.Helper()
	if err := testcli.Write(path, []byte(content)); err != nil {
		t.Fatal(err)
	}
}
