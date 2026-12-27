package direct

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"railmark/lib/i18n"
)

type ProviderSpec struct {
	ID             string
	Label          string
	Protocol       string
	DefaultBaseURL string
	DefaultModel   string
	EnvKeys        []string
}

type DirectProviderInput struct {
	ID       string `json:"id"`
	APIKey   string `json:"apiKey"`
	ClearKey bool   `json:"clearKey"`
	BaseURL  string `json:"baseUrl"`
	Model    string `json:"model"`
	Default  bool   `json:"default"`
}

type DirectProviderStatus struct {
	ID         string `json:"id"`
	Label      string `json:"label"`
	Protocol   string `json:"protocol"`
	Configured bool   `json:"configured"`
	FromEnv    bool   `json:"fromEnv"`
	KeyHint    string `json:"keyHint"`
	BaseURL    string `json:"baseUrl"`
	Model      string `json:"model"`
	IsDefault  bool   `json:"isDefault"`
}

type StoredProvider struct {
	APIKey  string `json:"apiKey,omitempty"`
	BaseURL string `json:"baseUrl,omitempty"`
	Model   string `json:"model,omitempty"`
}

type ConfigFile struct {
	DefaultProvider string                    `json:"defaultProvider,omitempty"`
	Providers       map[string]StoredProvider `json:"providers,omitempty"`
}

type ResolvedProvider struct {
	ID       string
	Label    string
	Protocol string
	APIKey   string
	BaseURL  string
	Model    string
}

var modelPattern = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.:/@+\[\]-]{0,127}$`)

var providerSpecs = []ProviderSpec{
	{ID: "openai", Label: "OpenAI", Protocol: "openai", DefaultBaseURL: "https://api.openai.com/v1", DefaultModel: "gpt-5.4", EnvKeys: []string{"OPENAI_API_KEY"}},
	{ID: "anthropic", Label: "Anthropic Claude", Protocol: "anthropic", DefaultBaseURL: "https://api.anthropic.com", DefaultModel: "claude-sonnet-4-6", EnvKeys: []string{"ANTHROPIC_API_KEY"}},
	{ID: "grok", Label: "xAI Grok", Protocol: "openai", DefaultBaseURL: "https://api.x.ai/v1", DefaultModel: "grok-4", EnvKeys: []string{"XAI_API_KEY"}},
	{ID: "gemini", Label: "Google Gemini", Protocol: "gemini", DefaultBaseURL: "https://generativelanguage.googleapis.com", DefaultModel: "gemini-2.5-pro", EnvKeys: []string{"GEMINI_API_KEY", "GOOGLE_API_KEY"}},
	{ID: "custom", Label: "自定义 OpenAI 兼容网关", Protocol: "openai", DefaultBaseURL: "", DefaultModel: "deepseek-chat", EnvKeys: nil},
}

func SpecByID(id string) (ProviderSpec, bool) {
	clean := strings.TrimSpace(strings.ToLower(id))
	for _, spec := range providerSpecs {
		if spec.ID == clean {
			return spec, true
		}
	}
	return ProviderSpec{}, false
}

func ReadConfig(configPath string) (ConfigFile, error) {
	raw, err := os.ReadFile(configPath)
	if errors.Is(err, os.ErrNotExist) {
		return ConfigFile{Providers: map[string]StoredProvider{}}, nil
	}
	if err != nil {
		return ConfigFile{}, i18n.New("无法读取直连 AI 配置")
	}
	var cfg ConfigFile
	if len(strings.TrimSpace(string(raw))) > 0 && json.Unmarshal(raw, &cfg) != nil {
		return ConfigFile{}, i18n.New("直连 AI 配置文件格式无效")
	}
	if cfg.Providers == nil {
		cfg.Providers = map[string]StoredProvider{}
	}
	return cfg, nil
}

func WriteConfig(configPath string, cfg ConfigFile) error {
	raw, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return i18n.New("无法序列化直连 AI 配置")
	}
	return WritePrivate(configPath, raw)
}

// WritePrivate atomically stores credentials for the current OS user only.
func WritePrivate(configPath string, raw []byte) error {
	if err := os.MkdirAll(filepath.Dir(configPath), 0700); err != nil {
		return i18n.New("无法创建直连 AI 配置目录")
	}
	tmp, err := os.CreateTemp(filepath.Dir(configPath), "ai-providers-*.tmp")
	if err != nil {
		return i18n.New("无法写入直连 AI 配置")
	}
	tmpPath := tmp.Name()
	cleanup := func() { _ = os.Remove(tmpPath) }
	if err := protectConfig(tmp); err != nil {
		_ = tmp.Close()
		cleanup()
		return i18n.New("无法设置配置文件权限")
	}
	if _, err := tmp.Write(append(raw, '\n')); err != nil {
		_ = tmp.Close()
		cleanup()
		return i18n.New("无法写入直连 AI 配置")
	}
	if err := tmp.Close(); err != nil {
		cleanup()
		return i18n.New("无法保存直连 AI 配置")
	}
	if err := os.Rename(tmpPath, configPath); err != nil {
		cleanup()
		return i18n.New("无法更新直连 AI 配置")
	}
	return nil
}

func LoadStatuses(configPath string) []DirectProviderStatus {
	cfg, err := ReadConfig(configPath)
	if err != nil {
		cfg = ConfigFile{Providers: map[string]StoredProvider{}}
	}
	statuses := make([]DirectProviderStatus, 0, len(providerSpecs))
	for _, spec := range providerSpecs {
		stored := cfg.Providers[spec.ID]
		key, fromEnv := effectiveKey(spec, stored)
		baseURL := strings.TrimSpace(stored.BaseURL)
		if baseURL == "" {
			baseURL = spec.DefaultBaseURL
		}
		model := strings.TrimSpace(stored.Model)
		if model == "" {
			model = spec.DefaultModel
		}
		statuses = append(statuses, DirectProviderStatus{
			ID:         spec.ID,
			Label:      i18n.Text(spec.Label),
			Protocol:   spec.Protocol,
			Configured: key != "" && (spec.ID != "custom" || baseURL != ""),
			FromEnv:    fromEnv,
			KeyHint:    maskKey(key),
			BaseURL:    baseURL,
			Model:      model,
			IsDefault:  cfg.DefaultProvider == spec.ID,
		})
	}
	return statuses
}

func SaveProvider(configPath string, input DirectProviderInput) ([]DirectProviderStatus, error) {
	spec, ok := SpecByID(input.ID)
	if !ok {
		return nil, i18n.New("不支持的直连模型提供商")
	}
	baseURL := strings.TrimRight(strings.TrimSpace(input.BaseURL), "/")
	if baseURL != "" && !strings.HasPrefix(baseURL, "http://") && !strings.HasPrefix(baseURL, "https://") {
		return nil, i18n.New("Base URL 必须以 http:// 或 https:// 开头")
	}
	model := strings.TrimSpace(input.Model)
	if model != "" && !modelPattern.MatchString(model) {
		return nil, i18n.New("默认模型名称格式无效")
	}
	cfg, err := ReadConfig(configPath)
	if err != nil {
		return nil, err
	}
	entry := cfg.Providers[spec.ID]
	if input.ClearKey {
		entry.APIKey = ""
	} else if trimmedKey := strings.TrimSpace(input.APIKey); trimmedKey != "" {
		entry.APIKey = trimmedKey
	}
	entry.BaseURL = baseURL
	entry.Model = model
	if entry.APIKey == "" && entry.BaseURL == "" && entry.Model == "" {
		delete(cfg.Providers, spec.ID)
	} else {
		cfg.Providers[spec.ID] = entry
	}
	if input.Default {
		cfg.DefaultProvider = spec.ID
	} else if cfg.DefaultProvider == spec.ID && entry.APIKey == "" {
		cfg.DefaultProvider = ""
	}
	if err := WriteConfig(configPath, cfg); err != nil {
		return nil, err
	}
	return LoadStatuses(configPath), nil
}

func ResolveProvider(configPath, id, modelOverride string) (ResolvedProvider, error) {
	cfg, err := ReadConfig(configPath)
	if err != nil {
		return ResolvedProvider{}, err
	}
	targetID := strings.TrimSpace(strings.TrimPrefix(id, "api:"))
	if targetID == "" || targetID == "auto" {
		targetID = pickAutoProvider(cfg)
	}
	spec, ok := SpecByID(targetID)
	if !ok {
		return ResolvedProvider{}, i18n.New("未配置可用的直连模型提供商")
	}
	stored := cfg.Providers[spec.ID]
	key, _ := effectiveKey(spec, stored)
	if key == "" {
		return ResolvedProvider{}, i18n.New("请先在 AI 设置中填写该直连提供商的 API Key")
	}
	baseURL := strings.TrimRight(strings.TrimSpace(stored.BaseURL), "/")
	if baseURL == "" {
		baseURL = spec.DefaultBaseURL
	}
	if spec.ID == "custom" && baseURL == "" {
		return ResolvedProvider{}, i18n.New("自定义兼容网关需要填写 Base URL")
	}
	model := strings.TrimSpace(modelOverride)
	if model == "" {
		model = strings.TrimSpace(stored.Model)
	}
	if model == "" {
		model = spec.DefaultModel
	}
	return ResolvedProvider{ID: spec.ID, Label: spec.Label, Protocol: spec.Protocol, APIKey: key, BaseURL: baseURL, Model: model}, nil
}

func pickAutoProvider(cfg ConfigFile) string {
	if spec, ok := SpecByID(cfg.DefaultProvider); ok {
		if k, _ := effectiveKey(spec, cfg.Providers[spec.ID]); k != "" {
			return spec.ID
		}
	}
	for _, spec := range providerSpecs {
		if k, _ := effectiveKey(spec, cfg.Providers[spec.ID]); k != "" {
			return spec.ID
		}
	}
	return ""
}

func effectiveKey(spec ProviderSpec, stored StoredProvider) (string, bool) {
	if k := strings.TrimSpace(stored.APIKey); k != "" {
		return k, false
	}
	for _, envKey := range spec.EnvKeys {
		if v := strings.TrimSpace(os.Getenv(envKey)); v != "" {
			return v, true
		}
	}
	return "", false
}

func maskKey(key string) string {
	if key == "" {
		return ""
	}
	if len(key) <= 8 {
		return "****"
	}
	return key[:4] + "••••" + key[len(key)-4:]
}
