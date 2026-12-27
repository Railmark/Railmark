package direct

import (
	"context"
	"encoding/json"
	"strings"

	"railmark/internal/automation/agent"
	"railmark/lib/i18n"
)

type turn func() (string, bool, error)

func Stream(ctx context.Context, p ResolvedProvider, system, prompt string, files agent.Files) (string, error) {
	var next turn
	var err error
	switch p.Protocol {
	case "anthropic":
		next = anthropicStream(ctx, p, system, prompt, files)
	case "gemini":
		next, err = geminiStream(ctx, p, system, prompt, files)
	default:
		next = openAIStream(ctx, p, system, prompt, files)
	}
	if err != nil {
		return "", i18n.New("直连模型初始化失败")
	}
	for round := range 32 {
		if round > 0 {
			if err := agent.Continue(ctx); err != nil {
				return "", err
			}
			agent.Started(ctx)
		}
		text, more, err := next()
		if err != nil {
			return "", i18n.New("直连模型调用失败，请检查配置与网络后重试")
		}
		if !more {
			if strings.TrimSpace(text) == "" {
				return "", i18n.New("直连模型未返回正文")
			}
			return text, nil
		}
	}
	return "", i18n.New("文件工具调用超过轮次上限")
}

func toolSchema(tool agent.Tool) map[string]any {
	var schema map[string]any
	_ = json.Unmarshal(tool.InputSchema, &schema)
	return schema
}
