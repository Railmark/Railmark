package cli

import (
	"context"
	"os"
	"path/filepath"
	"strings"

	"railmark/lib/i18n"
)

// IsolatedEnv excludes global API keys, development hooks, config paths and
// user login state. The authorized key is scoped to a single CLI invocation.
func IsolatedEnv(dir, keyName, key string) ([]string, error) {
	home := filepath.Join(dir, "home")
	if err := os.MkdirAll(home, 0700); err != nil {
		return nil, i18n.New("无法创建隔离的执行环境")
	}
	origin, _ := os.UserHomeDir()
	env := []string{}
	for _, item := range CLIEnv(origin) {
		name, _, _ := strings.Cut(item, "=")
		switch strings.ToUpper(name) {
		case "PATH", "LANG", "LC_ALL", "SYSTEMROOT", "WINDIR", "PATHEXT", "COMSPEC":
			env = append(env, item)
		}
	}
	for _, name := range []string{"HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TMPDIR", "TEMP", "TMP"} {
		env = append(env, name+"="+home)
	}
	return append(env, keyName+"="+key), nil
}

func IsolatedText(ctx context.Context, engine, binary, dir, model, prompt, key string) ([]byte, error) {
	if key == "" || !ModelName.MatchString(model) {
		return nil, i18n.New("缺少团队模型授权或模型设置")
	}
	switch engine {
	case "codex":
		env, err := IsolatedEnv(dir, "CODEX_API_KEY", key)
		if err != nil {
			return nil, err
		}
		env = append(env, "CODEX_HOME="+dir)
		return runCodex(ctx, binary, dir, dir, env, prompt, "", AgentText, model)
	case "claude":
		env, err := IsolatedEnv(dir, "ANTHROPIC_API_KEY", key)
		if err != nil {
			return nil, err
		}
		env = append(env, "CLAUDE_CONFIG_DIR="+dir)
		return claudeWithSettings(ctx, binary, dir, env, ClaudeSettings{}, prompt, "", AgentText, model)
	}
	return nil, i18n.New("此引擎尚不支持隔离的只读咨询")
}
