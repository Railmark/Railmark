package workflow

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	cap "railmark/internal/automation/capability"
	"railmark/internal/desktop"
	"railmark/internal/desktop/desktoptest"
	"railmark/internal/desktop/git"
	"railmark/internal/railmark"
)

// A real local profile, workflow ledger, target DB and generated-tool call.
// Only the native permission dialog is replaced so the test is headless.
func TestCapabilityLocalBridge(t *testing.T) {
	d := desktop.NewDesk(t.TempDir())
	actors := []json.RawMessage{json.RawMessage(`{"teamId":1,"id":3,"kind":"bot","enabled":true,"botEngine":"codex","botConfig":{"capabilities":[{"capability":"db.read","target":"orders"}]}}`)}
	desktoptest.StartWithActors(t, d, actors, 3)
	t.Cleanup(d.Spaces.Close)
	a := New(git.New(d))
	ctx := t.Context()
	key := d.Spaces.Key(1)
	scope := "desktop:" + key
	target := filepath.Join(t.TempDir(), "orders.db")
	db, e := sql.Open("sqlite", target)
	checked(t, e)
	_, e = db.Exec("CREATE TABLE orders(id TEXT, status TEXT); INSERT INTO orders VALUES ('O-42','paid')")
	checked(t, e)
	checked(t, db.Close())
	if _, e := a.CapabilityCenter(ctx, "desktop:other", `{"action":"list"}`); e == nil {
		t.Fatal("wrong space")
	}
	cmd := cap.Command{Action: "bind", Binding: cap.Form{Binding: cap.Binding{
		ID: "orders", Label: "Orders", Environment: "test", Capability: "db.read", Provider: "sqlite", Endpoint: target,
		Config: `{"table":"orders","keyColumn":"id","valueColumn":"status"}`,
	}}}
	raw, e := json.Marshal(cmd)
	checked(t, e)
	response, e := a.CapabilityCenter(ctx, scope, string(raw))
	checked(t, e)
	if strings.Contains(response, "orders.db") || strings.Contains(response, "valueColumn") {
		t.Fatal("leaked binding details")
	}
	response, e = a.CapabilityCenter(ctx, scope, `{"action":"verify","id":"orders","revision":1}`)
	checked(t, e)
	if !strings.Contains(response, `"verified":true`) {
		t.Fatal(response)
	}
	m, e := a.capabilities.Broker(scope)
	checked(t, e)
	t.Cleanup(m.Close)
	reqID, e := d.Spaces.Current().SaveRequirement(ctx, railmark.SaveRequirementInput{Title: "订单", State: "in_progress"})
	checked(t, e)
	snapshot := fmt.Sprintf(`{"id":"s","name":"read","runId":"r","workflowId":7,"workflowSnapshot":{"version":"v1","cloud":false},"status":"running","requirementId":%d,
 "stages":[{"id":"stage","actorId":3,"title":"Review","nodePolicy":{"capabilityActorId":3,"capabilities":[{"capability":"db.read","target":"orders","required":true}]}}],
 "stageIndex":0,"messages":[{"id":"m","actorId":3,"type":"plan","text":"review","stageIndex":0}],"docs":[],"comments":[]}`, reqID)
	_, e = a.CollabLedger(ctx, key, 1, `{"action":"save","id":"s","snapshot":`+snapshot+`}`)
	checked(t, e)
	const lease = `"token":"1234567890abcdef1234567890abcdef"`
	p := cap.Plan{Identity: cap.Identity{SessionID: "s", ActorID: "3", RunID: "r", StageID: "stage", Engine: "codex", RequirementID: reqID},
		Bot: []cap.Choice{{Target: "orders", Capability: "db.read"}}, Node: []cap.Choice{{Target: "orders", Capability: "db.read", Required: true}}}
	guard := func(c context.Context) error { return a.capabilities.CheckPlan(c, scope, p) }
	if guard(ctx) == nil {
		t.Fatal("no lease")
	}
	_, e = a.CollabLedger(ctx, key, 1, `{"action":"acquire","id":"s","revision":1,"owner":"user",`+lease+`}`)
	checked(t, e)
	checked(t, guard(ctx))
	forged := p
	forged.Node = []cap.Choice{{Target: "other", Capability: "db.read", Required: true}}
	if a.capabilities.CheckPlan(ctx, scope, forged) == nil {
		t.Fatal("forged binding")
	}
	if runtime.GOOS != "windows" {
		t.Run("CLI round trips in both modes", func(t *testing.T) {
			// A deterministic CLI fixture requests one real read via the host. Neither the
			// credential nor the status value may appear in the default model projection.
			dir := t.TempDir()
			t.Setenv("PATH", dir+":"+os.Getenv("PATH"))
			const cli = `#!/bin/sh
set -eu
while [ "$1" != "--output-last-message" ]; do shift; done
input=$(cat)
case "$input" in
  *orders.db*|*valueColumn*|*paid*) exit 3 ;;
  *capability_db_read*) ;;
  *) exit 4 ;;
esac
case "$input" in
  *上轮请求*status*ok*) echo '{"summary":"checked","unverifiedItems":[]}' > "$2" ;;
  *上轮请求*) exit 5 ;;
  *) echo '{"tool":"capability_db_read","arguments":{"version":1,"capability":"db.read","target":"orders","input":{"query":"order-status","params":{"orderId":"O-42"}}}}' > "$2" ;;
esac
echo '{"type":"turn.completed","usage":{"total_tokens":12}}'
`
			checked(t, os.WriteFile(filepath.Join(dir, "codex"), []byte(cli), 0700))
			for _, program := range []bool{true, false} {
				grant, err := m.Authorize(ctx, p, guard, func(string, bool) (bool, bool) { return true, false })
				checked(t, err)
				request := AgentRequest{Mode: "local", SpaceKey: key, CapabilityGrant: grant, SessionID: "s",
					RunID: "r", ActorID: "3", StageID: "stage", Engine: "codex", RequirementID: reqID, CodeMode: program, Prompt: "check"}
				result, err := a.executeAgent(ctx, request)
				checked(t, err)
				if !strings.Contains(result, "checked") {
					t.Fatal(result)
				}
				if _, err := a.executeAgent(ctx, request); err == nil {
					t.Fatal("grant survived model turn")
				}
			}
		})
	}
	token, e := m.Authorize(ctx, p, guard, func(string, bool) (bool, bool) { return true, true })
	checked(t, e)
	req := AgentRequest{Mode: "local", SpaceKey: key, CapabilityGrant: token, SessionID: "s", ActorID: "3", RunID: "r", StageID: "stage", Engine: "codex", RequirementID: reqID}
	files, release, e := a.capabilityTools(ctx, req)
	checked(t, e)
	defer release()
	if len(files.Tools) != 1 || files.Tools[0].Name != "capability_db_read" {
		t.Fatal(files.Tools)
	}
	request := json.RawMessage(`{"version":1,"capability":"db.read","target":"orders","input":{"query":"order-status","params":{"orderId":"O-42"}}}`)
	result, e := files.Invoke(ctx, "call", "capability_db_read", request)
	checked(t, e)
	if !strings.Contains(result, `"value":"paid"`) {
		t.Fatal(result)
	}
	_, e = a.CollabLedger(ctx, key, 1, `{"action":"release","id":"s",`+lease+`}`)
	checked(t, e)
	if value, e := files.Invoke(ctx, "again", "capability_db_read", request); e == nil || value != "" {
		t.Fatal("read after lease expired", value, e)
	}
	if _, _, e = a.capabilityTools(ctx, req); e == nil {
		t.Fatal("grant reused")
	}
	checked(t, d.SelectSpace(3, d.Spaces.Key(3)))
	if _, e := a.CapabilityCenter(ctx, scope, `{"action":"list"}`); e == nil {
		t.Fatal("wrong space accepted")
	}
}
