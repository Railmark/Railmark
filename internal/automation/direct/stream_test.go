package direct

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"testing"

	"railmark/internal/automation/agent"
)

type streamTransport func(*http.Request) (*http.Response, error)

func (f streamTransport) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }

func TestDirectOpenAIStreaming(t *testing.T) {
	old := http.DefaultClient
	defer func() { http.DefaultClient = old }()
	n := 0
	http.DefaultClient = &http.Client{Transport: streamTransport(func(req *http.Request) (*http.Response, error) {
		n++
		body, _ := io.ReadAll(req.Body)
		if !strings.Contains(string(body), `"stream":true`) || !strings.Contains(string(body), `"read_file"`) {
			t.Fatal("missing tools")
		}
		data := `{"delta":{"role":"assistant","reasoning_content":"thinking","tool_calls":[{"index":0,"id":"file1","type":"function","function":{"name":"read_file","arguments":"{\"path\":\"src.go\"}"}}]},"finish_reason":"tool_calls"}`
		if n == 2 {
			if !strings.Contains(string(body), "file result") {
				t.Fatal("missing tool result")
			}
			data = `{"delta":{"role":"assistant","content":"finished"},"finish_reason":"stop"}`
		}
		response := fmt.Sprintf("data: {\"id\":\"id\",\"choices\":[%s]}\n\ndata: [DONE]\n\n", data)
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: io.NopCloser(strings.NewReader(response))}, nil
	})}
	var events []string
	ctx := agent.WithEmitter(t.Context(), func(kind string, _ agent.Payload) { events = append(events, kind) })
	files := agent.Files{Tools: []agent.Tool{{Name: "read_file", InputSchema: json.RawMessage(`{"type":"object"}`)}}, Call: func(_ context.Context, name string, args json.RawMessage) (string, error) {
		if name != "read_file" || string(args) != `{"path":"src.go"}` {
			t.Fatal(name, string(args))
		}
		return "file result", nil
	}}
	text, err := Stream(ctx, ResolvedProvider{Protocol: "openai", APIKey: "test", Model: "test"}, "sys", "prompt", files)
	if err != nil || text != "finished" || !slices.Equal(events, []string{"thinking.delta", "tool.start", "tool.end", "stream.delta"}) {
		t.Fatal(text, err, events)
	}
}
