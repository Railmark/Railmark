package workflow

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"railmark/internal/automation/agent"
	"railmark/internal/automation/consult"
	"railmark/internal/desktop/desktoptest"
	"railmark/internal/desktop/dispatch"
)

// Each test has exactly one call or one currency unit available. The first
// reply asks the host to read a file, which would otherwise launch round two.
func TestDispatchToolContinuation(t *testing.T) {
	for _, engine := range []string{"codex", "grok", "unknown-fee", "two-rounds"} {
		t.Run(engine, func(t *testing.T) {
			dir := t.TempDir()
			countFile := filepath.Join(dir, "starts")
			name, meter := "grok", "amount"
			invocations, reservations, receipts, reads := 0, 0, 0, 0
			if engine == "codex" {
				if os.PathSeparator == '\\' {
					t.Skip("Unix fixture")
				}
				name, meter = "codex", "calls"
				t.Setenv("HOME", dir)
				t.Setenv("PATH", dir+":"+os.Getenv("PATH"))
				script := "#!/bin/sh\nset -e\ncat >/dev/null\necho x >> '" + countFile + "'\n" +
					`while [ "$1" != "--output-last-message" ]; do shift; done
printf '%s' '{"tool":"read_file","arguments":{}}' > "$2"
echo '{"type":"turn.completed","usage":{"total_tokens":12}}'`
				checked(t, os.WriteFile(filepath.Join(dir, "codex"), []byte(script), 0700))
			} else {
				old := http.DefaultClient
				t.Cleanup(func() { http.DefaultClient = old })
				http.DefaultClient = &http.Client{Transport: desktoptest.Transport(func(*http.Request) (*http.Response, error) {
					invocations++
					choice := `{"delta":{"role":"assistant","tool_calls":[{"index":0,"id":"id","type":"function","function":{"name":"read_file","arguments":"{}"}}]},"finish_reason":"tool_calls"}`
					if invocations > 1 {
						choice = `{"delta":{"role":"assistant","content":"ok"},"finish_reason":"stop"}`
					}
					usage := `{"total_tokens":12,"cost":1,"currency":"CNY"}`
					if engine == "unknown-fee" {
						usage = `{"total_tokens":12}`
					}
					body := `data: {"id":"id","choices":[` + choice + `],"usage":` + usage + "}\n\ndata: [DONE]\n\n"
					return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: io.NopCloser(strings.NewReader(body))}, nil
				})}
			}
			env := consult.Environment{Team: consult.Credentials{"openai": "test", "grok": "test"}}
			req := AgentRequest{ActorID: "22", Engine: name, CloudTeamID: 2, GitScope: "scope", RequirementID: 4, SessionID: "session"}
			var job string
			rpc := func(_ context.Context, mode, op string, p map[string]any, out any) error {
				switch op {
				case "lookup":
					*out.(**effectivePolicy) = &effectivePolicy{Mode: "team", Engine: name, Model: "model", Version: "v1"}
				case "reserve":
					if reservations != receipts || p["jobId"] == job {
						t.Fatal("previous turn not settled")
					}
					reservations++
					if reservations > 1 && engine != "two-rounds" {
						return errors.New("limit")
					}
					job = p["jobId"].(string)
					*out.(*dispatch.Task) = dispatch.Task{JobID: job, BotID: 22, Mode: mode, Engine: name, Model: "model", Meter: meter, Currency: "CNY", MaxCost: 1}
				case "start":
					*out.(*bool) = true
				case "finish":
					receipts++
					if p["jobId"] != job || p["started"] != true || p["tokens"] != int64(12) || p["error"] != nil {
						t.Fatal(p)
					}
					if meter == "amount" && engine != "unknown-fee" && p["cost"] != float64(1) {
						t.Fatal(p)
					}
					if engine == "unknown-fee" && p["cost"] != nil {
						t.Fatal("unknown fee settled")
					}
					ack := out.(*struct{ ID, Status string })
					ack.ID, ack.Status = job, "answered"
				default:
					t.Fatal(op)
				}
				return nil
			}
			files := agent.Files{Tools: []agent.Tool{{Name: "read_file", InputSchema: json.RawMessage(`{"type":"object"}`)}}, Call: func(context.Context, string, json.RawMessage) (string, error) { reads++; return "example", nil }}
			text, err := meteredEngine(t.Context(), req, rpc, nil, func(ctx context.Context, r AgentRequest) (string, error) {
				return env.Run(ctx, consult.Engine{ID: name, Model: r.Model}, "", "inspect", files, false)
			})
			if name == "codex" {
				data, _ := os.ReadFile(countFile)
				invocations = strings.Count(string(data), "x")
			}
			if reads != 1 || invocations != receipts {
				t.Fatalf("reads=%d calls=%d receipts=%d err=%v", reads, invocations, receipts, err)
			}
			if engine == "two-rounds" {
				if err != nil || text != "ok" || receipts != 2 {
					t.Fatal(err, receipts, text)
				}
			} else if err == nil || receipts != 1 || engine == "unknown-fee" && reservations != 1 {
				t.Fatal(err, receipts, reservations)
			}
		})
	}
}
