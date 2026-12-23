package direct

import (
	"bytes"
	"context"
	"encoding/json"
	"strings"
	"time"

	"github.com/anthropics/anthropic-sdk-go"
	aoption "github.com/anthropics/anthropic-sdk-go/option"
	"github.com/openai/openai-go"
	ooption "github.com/openai/openai-go/option"
	"google.golang.org/genai"

	"railmark/lib/i18n"
)

func CompleteJSON(ctx context.Context, resolved ResolvedProvider, systemPrompt, userPrompt, schemaJSON string) ([]byte, error) {
	fullSystem := strings.TrimSpace(systemPrompt)
	if schemaJSON != "" {
		fullSystem += "\n仅输出符合以下 JSON Schema 的严格 JSON 对象，不要包含 Markdown 代码块或多余文字：\n" + schemaJSON
	}

	var text string
	var err error
	switch resolved.Protocol {
	case "anthropic":
		text, err = callAnthropic(ctx, resolved, fullSystem, userPrompt)
	case "gemini":
		text, err = callGemini(ctx, resolved, fullSystem, userPrompt)
	default:
		text, err = callOpenAI(ctx, resolved, fullSystem, userPrompt)
	}
	if err != nil {
		return nil, err
	}
	return ExtractJSONObject([]byte(text))
}

func TestConnection(ctx context.Context, configPath, providerID string) (string, error) {
	resolved, err := ResolveProvider(configPath, providerID, "")
	if err != nil {
		return "", err
	}
	testCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()

	start := time.Now()
	out, err := CompleteJSON(testCtx, resolved, "You are a healthcheck endpoint.", `Return strictly {"ok":true}`, "")
	if err != nil {
		return "", err
	}
	var payload map[string]any
	if json.Unmarshal(out, &payload) != nil {
		return "", i18n.New("接口连通但返回非预期 JSON")
	}
	return i18n.Text("%s（%s）连通正常 · %dms", i18n.Text(resolved.Label), resolved.Model, time.Since(start).Milliseconds()), nil
}

func callOpenAI(ctx context.Context, resolved ResolvedProvider, systemPrompt, userPrompt string) (string, error) {
	opts := []ooption.RequestOption{ooption.WithAPIKey(resolved.APIKey)}
	if resolved.BaseURL != "" {
		opts = append(opts, ooption.WithBaseURL(resolved.BaseURL))
	}
	client := openai.NewClient(opts...)
	resp, err := client.Chat.Completions.New(ctx, openai.ChatCompletionNewParams{
		Model: resolved.Model,
		Messages: []openai.ChatCompletionMessageParamUnion{
			openai.SystemMessage(systemPrompt),
			openai.UserMessage(userPrompt),
		},
	})
	if err != nil {
		return "", i18n.Errorf("%s 调用失败：%w", i18n.Label(resolved.Label), err)
	}
	if len(resp.Choices) == 0 || strings.TrimSpace(resp.Choices[0].Message.Content) == "" {
		return "", i18n.Errorf("%s 没有返回内容", i18n.Label(resolved.Label))
	}
	return resp.Choices[0].Message.Content, nil
}

func callAnthropic(ctx context.Context, resolved ResolvedProvider, systemPrompt, userPrompt string) (string, error) {
	opts := []aoption.RequestOption{aoption.WithAPIKey(resolved.APIKey)}
	if resolved.BaseURL != "" && resolved.BaseURL != "https://api.anthropic.com" {
		opts = append(opts, aoption.WithBaseURL(resolved.BaseURL))
	}
	client := anthropic.NewClient(opts...)
	msg, err := client.Messages.New(ctx, anthropic.MessageNewParams{
		MaxTokens: 4096,
		Model:     anthropic.Model(resolved.Model),
		System:    []anthropic.TextBlockParam{{Text: systemPrompt}},
		Messages:  []anthropic.MessageParam{anthropic.NewUserMessage(anthropic.NewTextBlock(userPrompt))},
	})
	if err != nil {
		return "", i18n.Errorf("Claude API 调用失败：%w", err)
	}
	var out strings.Builder
	for _, block := range msg.Content {
		if block.Type == "text" {
			out.WriteString(block.Text)
		}
	}
	if strings.TrimSpace(out.String()) == "" {
		return "", i18n.New("Claude API 没有返回文本内容")
	}
	return out.String(), nil
}

func callGemini(ctx context.Context, resolved ResolvedProvider, systemPrompt, userPrompt string) (string, error) {
	cfg := &genai.ClientConfig{
		APIKey:  resolved.APIKey,
		Backend: genai.BackendGeminiAPI,
	}
	if resolved.BaseURL != "" && resolved.BaseURL != "https://generativelanguage.googleapis.com" {
		cfg.HTTPOptions = genai.HTTPOptions{BaseURL: resolved.BaseURL}
	}
	client, err := genai.NewClient(ctx, cfg)
	if err != nil {
		return "", i18n.Errorf("Gemini 客户端初始化失败：%w", err)
	}
	genCfg := &genai.GenerateContentConfig{
		SystemInstruction: genai.NewContentFromText(systemPrompt, genai.RoleUser),
		ResponseMIMEType:  "application/json",
	}
	resp, err := client.Models.GenerateContent(ctx, resolved.Model, genai.Text(userPrompt), genCfg)
	if err != nil {
		return "", i18n.Errorf("Gemini API 调用失败：%w", err)
	}
	text := resp.Text()
	if strings.TrimSpace(text) == "" {
		return "", i18n.New("Gemini API 没有返回内容")
	}
	return text, nil
}

func ExtractJSONObject(raw []byte) ([]byte, error) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return nil, i18n.New("模型没有返回内容")
	}
	if json.Valid(trimmed) && trimmed[0] == '{' {
		return trimmed, nil
	}
	inString, escaped, depth, start := false, false, 0, -1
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
	return nil, i18n.New("返回内容中未找到有效 JSON 对象")
}
