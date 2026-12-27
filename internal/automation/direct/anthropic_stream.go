package direct

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/anthropics/anthropic-sdk-go"
	"github.com/anthropics/anthropic-sdk-go/option"
	"railmark/internal/automation/agent"
)

func anthropicStream(ctx context.Context, p ResolvedProvider, system, prompt string, files agent.Files) turn {
	opts := []option.RequestOption{option.WithAPIKey(p.APIKey), option.WithMaxRetries(0)}
	if p.BaseURL != "" {
		opts = append(opts, option.WithBaseURL(p.BaseURL))
	}
	client := anthropic.NewClient(opts...)
	params := anthropic.MessageNewParams{MaxTokens: 16384, Model: anthropic.Model(p.Model), System: []anthropic.TextBlockParam{{Text: system}}, Messages: []anthropic.MessageParam{anthropic.NewUserMessage(anthropic.NewTextBlock(prompt))}}
	for _, tool := range files.Tools {
		var schema anthropic.ToolInputSchemaParam
		_ = json.Unmarshal(tool.InputSchema, &schema)
		params.Tools = append(params.Tools, anthropic.ToolUnionParam{OfTool: &anthropic.ToolParam{Name: tool.Name, Description: anthropic.String(tool.Description), InputSchema: schema}})
	}
	return func() (string, bool, error) {
		stream := client.Messages.NewStreaming(ctx, params)
		defer stream.Close()
		var message anthropic.Message
		var usage agent.Usage
		defer func() { agent.ReportUsage(ctx, usage) }()
		for stream.Next() {
			event := stream.Current()
			if event.Type == "message_start" {
				usage = agent.ParsedUsage([]byte(event.Message.Usage.RawJSON()), string(event.Message.Model))
			}
			if event.Type == "message_delta" {
				delta := agent.ParsedUsage([]byte(event.Usage.RawJSON()), usage.Model)
				if delta.Output != nil {
					usage.Output = delta.Output
				}
			}
			if err := message.Accumulate(event); err != nil {
				return "", false, err
			}
			if event.Type == "content_block_delta" {
				agent.Delta(ctx, message.ID, event.Delta.Text, event.Delta.Thinking)
			}
		}
		if err := stream.Err(); err != nil {
			return "", false, err
		}
		if message.StopReason != "tool_use" && message.StopReason != "end_turn" {
			return "", false, errors.New("incomplete message")
		}
		var text strings.Builder
		var results []anthropic.ContentBlockParamUnion
		for _, block := range message.Content {
			switch block.Type {
			case "text":
				text.WriteString(block.Text)
			case "tool_use":
				if message.StopReason != "tool_use" || len(results) >= 32 {
					return "", false, errors.New("invalid tool call")
				}
				value, err := files.Invoke(ctx, block.ID, block.Name, block.Input)
				if err != nil {
					value = err.Error()
				}
				results = append(results, anthropic.NewToolResultBlock(block.ID, value, err != nil))
			}
		}
		if len(results) == 0 {
			return text.String(), false, nil
		}
		params.Messages = append(params.Messages, message.ToParam(), anthropic.NewUserMessage(results...))
		return "", true, nil
	}
}
