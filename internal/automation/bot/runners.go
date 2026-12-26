package bot

import (
	"bytes"
	"encoding/json"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"railmark/internal/automation/cli"
	"railmark/lib/i18n"
)

const maxRunnerConfigBytes = 256 << 10

type BotRunnerInfo struct {
	ID             string   `json:"id"`
	Available      bool     `json:"available"`
	BinaryPath     string   `json:"binaryPath"`
	DetectedModels []string `json:"detectedModels,omitempty"`
	DetectedModel  string   `json:"detectedModel"`
	CustomGateway  bool     `json:"customGateway"`
	GatewayHost    string   `json:"gatewayHost"`
	CanAssist      bool     `json:"canAssist"`
}

var (
	tomlModelPattern   = regexp.MustCompile(`(?m)^\s*model\s*=\s*["']([^"']+)["']`)
	tomlBaseURLPattern = regexp.MustCompile(`(?m)^\s*(?:openai_)?base_url\s*=\s*["']([^"']+)["']`)
)

func DetectBotRunners() []BotRunnerInfo {
	home, _ := os.UserHomeDir()
	return []BotRunnerInfo{
		detectClaudeRunner(home),
		detectCodexRunner(home),
		detectOpenCodeRunner(home),
		detectGeminiRunner(home),
		detectAntigravityRunner(home),
		detectCursorRunner(home),
		detectPiRunner(home),
	}
}

func detectClaudeRunner(home string) BotRunnerInfo {
	bin := cli.FindCLI("claude", home)
	settings := cli.LoadClaudeSettings(home)
	model := validModelName(settings.Model)
	host := sanitizeURLHost(settings.Env["ANTHROPIC_BASE_URL"])
	return BotRunnerInfo{
		ID:            "claude",
		Available:     bin != "",
		BinaryPath:    bin,
		DetectedModel: model,
		CustomGateway: strings.TrimSpace(settings.Env["ANTHROPIC_BASE_URL"]) != "",
		GatewayHost:   host,
		CanAssist:     bin != "",
	}
}

func detectCodexRunner(home string) BotRunnerInfo {
	bin := cli.FindCLI("codex", home)
	codexHome := os.Getenv("CODEX_HOME")
	if codexHome == "" {
		codexHome = filepath.Join(home, ".codex")
	}
	raw, _ := readBoundedFile(filepath.Join(codexHome, "config.toml"), maxRunnerConfigBytes)
	model := ""
	if match := tomlModelPattern.FindSubmatch(raw); len(match) > 1 {
		model = validModelName(string(match[1]))
	}
	baseURL := strings.TrimSpace(os.Getenv("OPENAI_BASE_URL"))
	if baseURL == "" {
		if match := tomlBaseURLPattern.FindSubmatch(raw); len(match) > 1 {
			baseURL = strings.TrimSpace(string(match[1]))
		}
	}
	host := sanitizeURLHost(baseURL)
	return BotRunnerInfo{
		ID:            "codex",
		Available:     bin != "",
		BinaryPath:    bin,
		DetectedModel: model,
		CustomGateway: baseURL != "",
		GatewayHost:   host,
		CanAssist:     bin != "",
	}
}

func detectOpenCodeRunner(home string) BotRunnerInfo {
	bin := cli.FindCLI("opencode", home)
	raw, _ := readBoundedFile(filepath.Join(home, ".config", "opencode", "opencode.json"), maxRunnerConfigBytes)
	var cfg struct {
		Model string `json:"model"`
	}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &cfg)
	}
	return BotRunnerInfo{
		ID:            "opencode",
		Available:     bin != "",
		BinaryPath:    bin,
		DetectedModel: validModelName(cfg.Model),
		CanAssist:     bin != "",
	}
}

func detectGeminiRunner(home string) BotRunnerInfo {
	bin := cli.FindCLI("gemini", home)
	raw, _ := readBoundedFile(filepath.Join(home, ".gemini", "settings.json"), maxRunnerConfigBytes)
	model := ""
	if len(raw) > 0 {
		var parsed map[string]any
		if json.Unmarshal(raw, &parsed) == nil {
			if value, ok := parsed["model"].(string); ok {
				model = validModelName(value)
			} else if nested, ok := parsed["model"].(map[string]any); ok {
				if name, ok := nested["name"].(string); ok {
					model = validModelName(name)
				}
			}
		}
	}
	if model == "" {
		model = validModelName(os.Getenv("GEMINI_MODEL"))
	}
	return BotRunnerInfo{
		ID:            "gemini",
		Available:     bin != "",
		BinaryPath:    bin,
		DetectedModel: model,
		CanAssist:     bin != "",
	}
}

func detectAntigravityRunner(home string) BotRunnerInfo {
	bin := cli.FindCLI("agy", home)
	raw, _ := readBoundedFile(filepath.Join(home, ".gemini", "antigravity-cli", "settings.json"), maxRunnerConfigBytes)
	model := ""
	if len(raw) > 0 {
		var parsed map[string]any
		if json.Unmarshal(raw, &parsed) == nil {
			if value, ok := parsed["model"].(string); ok {
				model = validModelName(value)
			} else if nested, ok := parsed["model"].(map[string]any); ok {
				if name, ok := nested["name"].(string); ok {
					model = validModelName(name)
				}
			}
		}
	}
	return BotRunnerInfo{
		ID:            "antigravity",
		Available:     bin != "",
		BinaryPath:    bin,
		DetectedModel: model,
		CanAssist:     bin != "",
	}
}

func detectCursorRunner(home string) BotRunnerInfo {
	bin := cli.FindCLI("cursor-agent", home)
	if bin == "" {
		bin = cli.FindCLI("cursor", home)
	}
	return BotRunnerInfo{
		ID:         "cursor",
		Available:  bin != "",
		BinaryPath: bin,
		CanAssist:  false,
	}
}

func validModelName(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || !cli.ModelName.MatchString(trimmed) {
		return ""
	}
	return trimmed
}

func sanitizeURLHost(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" {
		return ""
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return ""
	}
	return parsed.Host
}

func readBoundedFile(path string, limit int64) ([]byte, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, limit))
	if err != nil {
		return nil, err
	}
	return data, nil
}

func extractJSONObject(raw []byte) ([]byte, error) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return nil, i18n.New("CLI 没有返回内容")
	}
	if json.Valid(trimmed) && trimmed[0] == '{' {
		return trimmed, nil
	}
	inString := false
	escaped := false
	depth := 0
	start := -1
	for i, ch := range trimmed {
		if escaped {
			escaped = false
			continue
		}
		if inString {
			if ch == '\\' {
				escaped = true
			} else if ch == '"' {
				inString = false
			}
			continue
		}
		if ch == '"' {
			inString = true
			continue
		}
		if ch == '{' {
			if depth == 0 {
				start = i
			}
			depth++
			continue
		}
		if ch == '}' && depth > 0 {
			depth--
			if depth == 0 && start >= 0 {
				candidate := trimmed[start : i+1]
				if json.Valid(candidate) {
					return candidate, nil
				}
				start = -1
			}
		}
	}
	return nil, i18n.New("CLI 返回中未找到有效 JSON 对象")
}
