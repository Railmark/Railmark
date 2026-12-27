package direct

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/openai/openai-go"
	"github.com/openai/openai-go/option"
	"railmark/internal/automation/agent"
)

func openAIStream(ctx context.Context, p ResolvedProvider, system, prompt string, files agent.Files) turn {
	return openAIRequest(ctx, p, system, prompt, files, false)
}

// A failed stream may already have been billed. Never allow the SDK or a
// model-supplied tool request to issue another paid request for a branch.
func ReadOnlyStream(ctx context.Context, p ResolvedProvider, system, prompt string) (string, error) {
	text, more, err := openAIRequest(ctx, p, system, prompt, agent.Files{}, true)()
	if err != nil || more {
		return "", errors.New("只读分支执行失败，请核对模型调用记录")
	}
	return text, nil
}

func openAIRequest(ctx context.Context, p ResolvedProvider, system, prompt string, files agent.Files, readOnly bool) turn {
	opts := []option.RequestOption{option.WithAPIKey(p.APIKey), option.WithMaxRetries(0)}
	if p.BaseURL != "" {
		opts = append(opts, option.WithBaseURL(p.BaseURL))
	}
	client := openai.NewClient(opts...)
	params := openai.ChatCompletionNewParams{Model: p.Model, Messages: []openai.ChatCompletionMessageParamUnion{openai.SystemMessage(system), openai.UserMessage(prompt)}}
	params.StreamOptions = openai.ChatCompletionStreamOptionsParam{IncludeUsage: openai.Bool(true)}
	for _, tool := range files.Tools {
		params.Tools = append(params.Tools, openai.ChatCompletionToolParam{Function: openai.FunctionDefinitionParam{Name: tool.Name, Description: openai.String(tool.Description), Parameters: toolSchema(tool)}})
	}
	return func() (string, bool, error) {
		stream := client.Chat.Completions.NewStreaming(ctx, params)
		defer stream.Close()
		var acc openai.ChatCompletionAccumulator
		var usage agent.Usage
		var fee string
		defer func() { agent.RecordFee(ctx, fee) }()
		defer func() { agent.ReportUsage(ctx, usage) }()
		for stream.Next() {
			chunk := stream.Current()
			if chunk.Usage.RawJSON() != "" {
				model := chunk.Model
				if model == "" {
					model = p.Model
				}
				fee = chunk.Usage.RawJSON()
				usage = agent.ParsedUsage([]byte(fee), model)
			}
			if !acc.AddChunk(chunk) {
				return "", false, errors.New("invalid chunk")
			}
			if len(chunk.Choices) == 0 {
				continue
			}
			delta := chunk.Choices[0].Delta
			var extra struct {
				Reasoning string `json:"reasoning_content"`
				Thinking  string `json:"reasoning"`
			}
			_ = json.Unmarshal([]byte(delta.RawJSON()), &extra)
			agent.Delta(ctx, chunk.ID, delta.Content, extra.Reasoning+extra.Thinking)
		}
		if err := stream.Err(); err != nil {
			return "", false, err
		}
		if len(acc.Choices) == 0 {
			return "", false, errors.New("missing choice")
		}
		choice := acc.Choices[0]
		msg := choice.Message
		if choice.FinishReason == "stop" && len(msg.ToolCalls) == 0 {
			return msg.Content, false, nil
		}
		if readOnly || choice.FinishReason != "tool_calls" || len(msg.ToolCalls) == 0 || len(msg.ToolCalls) > 32 {
			return "", false, errors.New("incomplete message")
		}
		params.Messages = append(params.Messages, msg.ToParam())
		for _, call := range msg.ToolCalls {
			text, err := files.Invoke(ctx, call.ID, call.Function.Name, json.RawMessage(call.Function.Arguments))
			if err != nil {
				text = err.Error()
			}
			params.Messages = append(params.Messages, openai.ToolMessage(text, call.ID))
		}
		return "", true, nil
	}
}
