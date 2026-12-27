package consult

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"railmark/internal/automation/agent"
)

func TestTeamGrants(t *testing.T) {
	t.Setenv("XAI_API_KEY", "personal")
	team := Environment{Team: Credentials{"openai": "dedicated"}}
	for _, engine := range []Engine{
		{ID: "grok", Model: "grok4"}, {ID: "custom", Model: "test"},
		{ID: "pi", Model: "anthropic/only"}, {ID: "codex"}, {ID: "auto", Model: "test"},
		{ID: "codex", Model: "--bogus"}, {ID: "cursor", Model: "test"},
		{ID: "gemini", Model: "test"}, {ID: "opencode", Model: "test"}, {ID: "antigravity", Model: "test"},
	} {
		if err := team.Check(engine); err == nil {
			t.Fatalf("grant not enforced for %#v", engine)
		}
	}
	for _, bad := range []Credentials{
		nil, {}, {"unknown": "key"}, {"openai": "line\nbreak"}, {"custom": "key"},
		{"custom": "key", "customBaseUrl": "http://example.test"}, {"custom": "key", "customBaseUrl": "https://user:pw@example.test"},
	} {
		if bad.Validate() == nil {
			t.Fatal("accepted invalid grant")
		}
	}
	team = Environment{Team: Credentials{"custom": "key", "customBaseUrl": "https://gateway.test/api"}}
	p, err := team.provider("custom", "designated")
	if err != nil || p.APIKey != "key" || p.Model != "designated" || p.BaseURL != "https://gateway.test/api" {
		t.Fatal("bad provider")
	}
	if _, err := team.Run(t.Context(), Engine{ID: "custom", Model: "designated"}, "", "", agent.Files{Tools: []agent.Tool{{Name: "read_file"}}}, true); err == nil {
		t.Fatal("tools allowed for a comment")
	}
}

func TestTeamIsolation(t *testing.T) {
	if os.PathSeparator == '\\' {
		t.Skip("Unix CLI fixtures")
	}
	dir := t.TempDir()
	t.Setenv("PATH", dir+":"+os.Getenv("PATH"))
	t.Setenv("HOME", dir)
	t.Setenv("ANTHROPIC_AUTH_TOKEN", "from-personal")
	t.Setenv("ANTHROPIC_BASE_URL", "https://user.test")
	t.Setenv("OPENAI_API_KEY", "from-personal")
	t.Setenv("CODEX_HOME", dir)
	t.Setenv("RAILMARK_CAPTURE", "from-personal")
	for _, tt := range []struct{ engine, model, script string }{
		{"codex", "selected-model", `
[ "$CODEX_API_KEY" = "team-openai" ] && [ -z "$OPENAI_API_KEY" ] && [ "$CODEX_HOME" -ef . ] || exit 2
case "$*" in *"--disable shell_tool"*"--ignore-user-config"*"--sandbox read-only"*) ;; *) exit 3;; esac
while [ "$1" != "--output-last-message" ]; do shift; done
printf '%s' 'safe' > "$2"
echo '{"type":"turn.completed","usage":{"total_tokens":8}}'`},
		{"claude", "selected-model", `
[ "$ANTHROPIC_API_KEY" = "team-anthropic" ] && [ -z "$OPENAI_API_KEY" ] || exit 2
case "$*" in *"--safe-mode --restricted --strict-mcp-config"*"--tools  --max-turns"*) ;; *) exit 3;; esac
echo '{"type":"result","subtype":"success","result":"safe","usage":{"total_tokens":8}}'`},
		{"pi", "openai/selected-model", `
[ "$OPENAI_API_KEY" = "team-openai" ] && [ -z "$ANTHROPIC_API_KEY" ] || exit 2
case "$*" in *"--no-tools --no-extensions --no-skills"*"--model openai/selected-model"*) ;; *) exit 3;; esac
echo '{"type":"agent_end","messages":[{"role":"assistant","content":[{"type":"text","text":"safe"}],"usage":{"totalTokens":8}}]}'`},
	} {
		t.Run(tt.engine, func(t *testing.T) {
			script := `#!/bin/sh
set -e
[ -z "$ANTHROPIC_AUTH_TOKEN" ] && [ -z "$ANTHROPIC_BASE_URL" ] && [ -z "$RAILMARK_CAPTURE" ] || exit 1
case "$*" in *team-openai*|*team-anthropic*|*personal*|*private-prompt*) exit 2;; *selected-model*) ;; *) exit 3;; esac
read -r question || test -n "$question"
case "$question" in *private-prompt*) ;; *) exit 4;; esac
` + tt.script
			if err := os.WriteFile(filepath.Join(dir, tt.engine), []byte(script), 0700); err != nil {
				t.Fatal(err)
			}
			env := Environment{Team: Credentials{"openai": "team-openai", "anthropic": "team-anthropic"}}
			started := 0
			var tokens int64
			ctx := agent.WithStart(t.Context(), func() { started++ })
			ctx = agent.WithEmitter(ctx, func(kind string, p agent.Payload) {
				if kind == "model.usage" && p.Usage.Total != nil {
					tokens += *p.Usage.Total
				}
			})
			out, err := env.Run(ctx, Engine{ID: tt.engine, Model: tt.model}, "", "private-prompt", agent.Files{}, true)
			if err != nil || strings.TrimSpace(out) != "safe" || started != 1 || tokens != 8 {
				t.Fatal(out, err, started, tokens)
			}
		})
	}
}
