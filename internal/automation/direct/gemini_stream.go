package direct

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"google.golang.org/genai"
	"railmark/internal/automation/agent"
)

func geminiStream(ctx context.Context, p ResolvedProvider, system, prompt string, files agent.Files) (turn, error) {
	cfg := &genai.ClientConfig{APIKey: p.APIKey, Backend: genai.BackendGeminiAPI}
	if p.BaseURL != "" && p.BaseURL != "https://generativelanguage.googleapis.com" {
		cfg.HTTPOptions = genai.HTTPOptions{BaseURL: p.BaseURL}
	}
	client, err := genai.NewClient(ctx, cfg)
	if err != nil {
		return nil, err
	}
	params := &genai.GenerateContentConfig{SystemInstruction: genai.NewContentFromText(system, genai.RoleUser), ThinkingConfig: &genai.ThinkingConfig{IncludeThoughts: true}}
	messages := genai.Text(prompt)
	if len(files.Tools) > 0 {
		tools := &genai.Tool{}
		for _, tool := range files.Tools {
			tools.FunctionDeclarations = append(tools.FunctionDeclarations, &genai.FunctionDeclaration{Name: tool.Name, Description: tool.Description, ParametersJsonSchema: toolSchema(tool)})
		}
		params.Tools = []*genai.Tool{tools}
	}
	return func() (string, bool, error) {
		var parts, results []*genai.Part
		var text strings.Builder
		var finish genai.FinishReason
		var usage agent.Usage
		defer func() { agent.ReportUsage(ctx, usage) }()
		for chunk, err := range client.Models.GenerateContentStream(ctx, p.Model, messages, params) {
			if err != nil {
				return "", false, err
			}
			if meta := chunk.UsageMetadata; meta != nil {
				usage.Model = chunk.ModelVersion
				if meta.PromptTokenCount > 0 {
					input := int64(meta.PromptTokenCount)
					usage.Input = &input
				}
				if meta.CandidatesTokenCount > 0 {
					output := int64(meta.CandidatesTokenCount)
					usage.Output = &output
				}
				if meta.TotalTokenCount > 0 {
					total := int64(meta.TotalTokenCount)
					usage.Total = &total
				}
			}
			if len(chunk.Candidates) == 0 {
				continue
			}
			candidate := chunk.Candidates[0]
			if candidate.FinishReason != "" {
				finish = candidate.FinishReason
			}
			if candidate.Content == nil {
				continue
			}
			for _, part := range candidate.Content.Parts {
				parts = append(parts, part)
				if part.Thought {
					agent.Delta(ctx, chunk.ResponseID, "", part.Text)
					continue
				}
				text.WriteString(part.Text)
				agent.Delta(ctx, chunk.ResponseID, part.Text, "")
			}
		}
		if finish != genai.FinishReasonStop {
			return "", false, errors.New("incomplete message")
		}
		for _, part := range parts {
			call := part.FunctionCall
			if call == nil {
				continue
			}
			if len(results) >= 32 {
				return "", false, errors.New("too many calls")
			}
			args, _ := json.Marshal(call.Args)
			value, err := files.Invoke(ctx, call.ID, call.Name, args)
			response := map[string]any{"result": value}
			if err != nil {
				response = map[string]any{"error": err.Error()}
			}
			result := genai.NewPartFromFunctionResponse(call.Name, response)
			result.FunctionResponse.ID = call.ID
			results = append(results, result)
		}
		if len(results) == 0 {
			return text.String(), false, nil
		}
		messages = append(messages, &genai.Content{Role: "model", Parts: parts}, &genai.Content{Role: "user", Parts: results})
		return "", true, nil
	}, nil
}
