package workflow

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"railmark/internal/automation/agent"
)

func TestAgentProgramBoundary(t *testing.T) {
	for _, mode := range []bool{true, false} {
		req := AgentRequest{Prompt: "本轮任务", CodeMode: mode}
		execute := func(input string) (string, error) {
			text, err := req.runReply(t.Context(), agent.Files{}, func(ctx context.Context, prompt string, files agent.Files) (string, error) {
				if strings.Contains(prompt, agent.ReplyProgram) != mode || len(files.Tools) != 0 {
					t.Fatal(prompt, files.Tools)
				}
				return input, nil
			})
			if err != nil {
				return "", err
			}
			return structuredReply(text)
		}
		text, err := execute("reply(\"摘要\",[])")
		if (err == nil) != mode || mode && !strings.Contains(text, "\"codeMode\":true") {
			t.Fatal(text, err)
		}
		legacy, err := execute("```json\n{\"summary\":\"摘要\",\"unverifiedItems\":[],\"codeMode\":true,\"evidence\":[\"fake\"]}\n```")
		var got map[string]any
		if err != nil || json.Unmarshal([]byte(legacy), &got) != nil || got["codeMode"] != nil || mode && len(got["evidence"].([]any)) != 0 {
			t.Fatal(legacy, err)
		}
	}
}
