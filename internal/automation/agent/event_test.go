package agent

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

func TestEventProjectionAndReplay(t *testing.T) {
	var bus Bus
	emit := bus.Emitter(AgentEvent{SessionID: "s", RunID: "r"}, nil)
	ctx := WithEmitter(t.Context(), emit)
	Delta(ctx, "id", "/Users/private", "local-thought")
	Send(ctx, "tool.start", Payload{Summary: "local-tool"})
	raw, _ := json.Marshal(map[string]any{
		"summary": "完成 /Users/alice/a.go", "question": "是否放行", "options": []string{"同意"}, "unverifiedItems": []string{"待验证"},
		"document": Payload{DocID: "d", Version: 1, Markdown: "```go\nconst secret = 42\n```"},
	})
	Milestones(ctx, string(raw))
	entries := bus.Since(0)
	if len(entries) != 8 {
		t.Fatalf("events: %+v", entries)
	}
	for i, event := range entries {
		if event.Seq != int64(i+1) {
			t.Fatalf("sequence: %+v", event)
		}
		if i < 3 && event.Visibility != VisibilityLocalOnly {
			t.Fatal("local event leaked")
		}
		if event.Visibility == VisibilityCloudMilestone {
			data, _ := json.Marshal(event)
			for _, private := range []string{"local-thought", "local-tool", "alice", "secret"} {
				if strings.Contains(string(data), private) {
					t.Fatal("unsafe projection")
				}
			}
		}
	}
	if len(bus.Since(3)) != 5 || entries[3].Type != "milestone.question" || len(entries[3].Payload.Options) != 1 {
		t.Fatal("replay")
	}
}

func TestProjectJSONRejectsLocalData(t *testing.T) {
	for _, input := range []string{`{"events":[{"visibility":"local_only"}]}`, `{"thinking":"private"}`, `{"delta":"text"}`, `{"token":"abc"}`, `{}{}`} {
		if _, err := ProjectJSON(input); err == nil {
			t.Fatal(input)
		}
	}
	projected, err := ProjectJSON(`{"docs":[{"markdown":"C:\\Users\\name\\project","summary":"sk-abcdef0123456789"}],"version":9007199254740993}`)
	if err != nil || strings.Contains(projected, "name") || strings.Contains(projected, "abcdef") || !strings.Contains(projected, "9007199254740993") {
		t.Fatal(projected, err)
	}
}

func TestToolBoundary(t *testing.T) {
	files := Files{Tools: []Tool{{Name: "read_file"}}, Call: func(context.Context, string, json.RawMessage) (string, error) { return "data", nil }}
	for _, name := range []string{"edit_file", "bash"} {
		if _, err := files.Invoke(t.Context(), "id", name, nil); err == nil {
			t.Fatal("unexpected tool", name)
		}
	}
}
