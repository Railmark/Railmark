package workflow

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"railmark/internal/automation/agent"
	cap "railmark/internal/automation/capability"
	"railmark/internal/automation/direct"
	"railmark/internal/automation/pi"
	"railmark/internal/desktop/capabilities"
	"railmark/internal/desktop/desktoptest"
)

type engineReadProbe struct{ calls int }

func (p *engineReadProbe) Verify(context.Context, cap.Binding) error { return nil }
func (p *engineReadProbe) Execute(context.Context, cap.Binding, cap.Request) (cap.Observation, error) {
	p.calls++
	return cap.Observation{Value: `{"status":"private-value"}`}, nil
}

// Only the remote model and underlying database are replaced. No repository,
// model credentials or user CLI configuration is needed.
func TestCapabilityEngineParity(t *testing.T) {
	for _, engine := range []string{"direct", "pi"} {
		for _, target := range []string{"orders", "other"} {
			t.Run(engine+"/"+target, func(t *testing.T) {
				if engine == "pi" && runtime.GOOS == "windows" {
					t.Skip("POSIX RPC fixture")
				}
				ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
				defer cancel()
				db := new(engineReadProbe)
				m, e := cap.Open(t.TempDir(), "scope", cap.Registry{"mysql": {Provider: db, Available: true, Capabilities: []string{"db.read"}}}, func(string) {})
				checked(t, e)
				defer m.Close()
				binding := cap.Binding{ID: "orders", Label: "Orders", Capability: "db.read", Provider: "mysql", Environment: "test", Endpoint: "localhost:3306", Config: `{"table":"private_table","user":"reader"}`}
				checked(t, m.Update(ctx, cap.Command{Action: "bind", Binding: cap.Form{Binding: binding, Password: "private-password"}}))
				checked(t, m.Update(ctx, cap.Command{Action: "verify", ID: "orders", Revision: 1}))
				c := cap.Choice{Capability: "db.read", Target: "orders"}
				p := cap.Plan{Identity: cap.Identity{Engine: engine, SessionID: "s", RunID: "r", ActorID: "3", StageID: "x", RequirementID: 3}, Bot: []cap.Choice{c}, Node: []cap.Choice{c}}
				token, e := m.Authorize(ctx, p, func(context.Context) error { return nil }, func(string, bool) (bool, bool) { return true, false })
				checked(t, e)
				g, e := m.Take(token, p.Identity)
				checked(t, e)
				files, e := (agent.Files{}).WithCapabilities(capabilities.Files(g))
				checked(t, e)
				if len(files.Tools) != 1 || files.Tools[0].Name != "capability_db_read" {
					t.Fatal("unexpected tools")
				}
				args := fmt.Sprintf(`{"version":1,"capability":"db.read","target":%q,"input":{"query":"order-status","params":{"orderId":"O-42"}}}`, target)
				expected, calls := "SCOPE_DENIED", 0
				if target == "orders" {
					expected, calls = "ok", 1
				}
				var reply string
				if engine == "direct" {
					old := http.DefaultClient
					defer func() { http.DefaultClient = old }()
					requests := 0
					http.DefaultClient = &http.Client{Transport: desktoptest.Transport(func(req *http.Request) (*http.Response, error) {
						requests++
						data, err := io.ReadAll(req.Body)
						checked(t, err)
						model := string(data)
						for _, bad := range []string{"private-", "private_table", "localhost:3306", token, "read_file"} {
							if strings.Contains(model, bad) {
								t.Fatal("private data in model input")
							}
						}
						if !strings.Contains(model, "capability_db_read") {
							t.Fatal("missing capability")
						}
						part := fmt.Sprintf(`{"delta":{"role":"assistant","tool_calls":[{"index":0,"id":"c1","type":"function","function":{"name":"capability_db_read","arguments":%q}}]},"finish_reason":"tool_calls"}`, args)
						if requests > 1 {
							if !strings.Contains(model, expected) || (target == "orders" && !strings.Contains(model, `\"status\":\"ok\"`)) {
								t.Fatalf("expected %s", expected)
							}
							part = `{"delta":{"role":"assistant","content":"done"},"finish_reason":"stop"}`
						}
						body := "data: {\"id\":\"id\",\"choices\":[" + part + "]}\n\ndata: [DONE]\n\n"
						return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: io.NopCloser(strings.NewReader(body))}, nil
					})}
					reply, e = direct.Stream(ctx, direct.ResolvedProvider{Protocol: "openai", APIKey: "test", Model: "test", BaseURL: "https://example.invalid/v1"}, "sys", "check", files)
					checked(t, e)
					if requests != 2 {
						t.Fatal(requests)
					}
				} else {
					dir := t.TempDir()
					bin := filepath.Join(dir, "pi")
					step, _ := json.Marshal(map[string]any{"type": "message_update", "assistantMessageEvent": map[string]string{"type": "text_delta", "delta": `{"tool":"capability_db_read","arguments":` + args + "}"}})
					script := `#!/bin/sh
set -eu
read -r first
case "$first" in *capability_db_read*) ;; *) exit 3;; esac
printf '%s\n' '{"type":"turn_start"}' '` + string(step) + `' '{"type":"agent_end"}'
read -r next
printf '%s\n' "$first" "$next" > wire
case "$next" in *` + expected + `*) ;; *) exit 4;; esac
printf '%s\n' '{"type":"turn_start"}' '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"done"}}' '{"type":"agent_end"}'
`
					checked(t, os.WriteFile(bin, []byte(script), 0700))
					out, err := pi.RunWithEnv(ctx, bin, dir, "openai/test", "", "check", files, []string{"HOME=" + dir})
					checked(t, err)
					reply = string(out)
					wire, err := os.ReadFile(filepath.Join(dir, "wire"))
					checked(t, err)
					if target == "orders" && !strings.Contains(strings.ReplaceAll(string(wire), `\`, ""), `"status":"ok"`) {
						t.Fatal("missing successful RPC status")
					}
					for _, bad := range []string{"private-", "private_table", "localhost:3306", token, "read_file"} {
						if strings.Contains(string(wire), bad) {
							t.Fatal("private data in Pi input")
						}
					}
				}
				if reply != "done" || db.calls != calls {
					t.Fatalf("reply=%q, provider calls=%d", reply, db.calls)
				}
			})
		}
	}
}
