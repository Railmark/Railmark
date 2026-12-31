package capability

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestCapabilityAgentComparison(t *testing.T) {
	p := new(fakeProvider)
	m := fakeBroker(t, p, t.TempDir(), "orders")
	bindTest(t, m, "orders", 0)
	bindTest(t, m, "orders-db", 0)
	plan := plan()
	db := Choice{Capability: "db.read", Target: "orders-db"}
	plan.Node = append(plan.Node, db)
	plan.Bot = append(plan.Bot, db)
	ctx := t.Context()
	id, e := m.Authorize(ctx, plan, always, approved)
	if e != nil {
		t.Fatal(e)
	}
	g, e := m.Take(id, plan.Identity)
	if e != nil {
		t.Fatal(e)
	}
	query := `{"version":1,"capability":"db.read","target":"orders-db","input":{"query":"order-status","params":{"orderId":"O-42"}}}`
	compare := func(w, d Observation) string {
		if w.Value == d.Value {
			return "match"
		}
		return "mismatch"
	}
	call := func(c, body string, want bool) {
		t.Helper()
		result, e := g.Call(ctx, c, []byte(body), compare)
		if e != nil || strings.Contains(result, "pending") || strings.Contains(result, "orderId") || strings.Contains(result, "O-42") || strings.Contains(result, "match") != want {
			t.Fatal(result, e)
		}
	}
	call("web.read", testRead, false)
	call("db.read", strings.Replace(query, "O-42", "O-99", 1), false)
	call("db.read", query, true)
	record := g.captures[db]
	if record.Source.Kind != "database" || record.Source.Provider != "mysql" || record.DataRef == "" || record.Source.BindingRevision != 2 {
		t.Fatal(record)
	}
	raw, _ := json.Marshal(record)
	if strings.Contains(string(raw), "pending") || strings.Contains(string(raw), "O-42") {
		t.Fatal("raw observation in DTO")
	}
	record.Source.ObservedAt = time.Now().Add(-time.Minute)
	g.captures[db] = record
	call("web.read", testRead, false)
	record.Source.ObservedAt = time.Now()
	record.environment = "other"
	g.captures[db] = record
	call("web.read", testRead, false)
	m.Cancel(id)
	if len(g.captures) > 0 {
		t.Fatal("retained observations")
	}
}

type fileProvider struct {
	*fakeProvider
	path string
}

func (p fileProvider) Executable() string { return p.path }

func TestCapabilityInvalidatedInstallation(t *testing.T) {
	path := filepath.Join(t.TempDir(), "driver")
	if e := os.WriteFile(path, []byte("before"), 0600); e != nil {
		t.Fatal(e)
	}
	p := new(fakeProvider)
	m := fakeBroker(t, p, t.TempDir(), "installation")
	entry := m.providers["ego"]
	entry.Provider = fileProvider{p, path}
	m.providers["ego"] = entry
	bindTest(t, m, "orders", 0)
	g := grantTest(t, m)
	if e := os.WriteFile(path, []byte("after"), 0600); e != nil {
		t.Fatal(e)
	}
	if _, e := g.Invoke(t.Context(), "web.read", []byte(testRead)); e != Stale || p.calls != 0 {
		t.Fatal(e)
	}
	snap, e := m.Snapshot(t.Context())
	if e != nil || len(snap.Bindings) != 1 || snap.Bindings[0].Verified {
		t.Fatal(snap, e)
	}
}

func TestCapabilityResourceLockAndRetiredAuthorization(t *testing.T) {
	started, finish := make(chan struct{}), make(chan struct{})
	p := &fakeProvider{read: func(ctx context.Context, _ Binding, _ Request) (Observation, error) {
		close(started)
		select {
		case <-finish:
			return Observation{Value: "late"}, nil
		case <-ctx.Done():
			return Observation{}, ctx.Err()
		}
	}}
	dir := t.TempDir()
	a := fakeBroker(t, p, dir, "team-1")
	b := fakeBroker(t, new(fakeProvider), dir, "team-2")
	bindTest(t, a, "orders", 0)
	bindTest(t, b, "orders", 0)
	g, h := grantTest(t, a), grantTest(t, b)
	done := make(chan error)
	go func() {
		_, e := g.Invoke(t.Context(), "web.read", []byte(testRead))
		done <- e
	}()
	<-started
	if _, e := h.Invoke(t.Context(), "web.read", []byte(testRead)); e != Busy {
		t.Fatal(e)
	}
	if e := a.Update(t.Context(), Command{Action: "unbind", Revision: 2, ID: "orders"}); e != nil {
		t.Fatal(e)
	}
	close(finish)
	if e := <-done; e != Interrupted {
		t.Fatal(e)
	}
	if _, e := h.Invoke(t.Context(), "web.read", []byte(testRead)); e != nil {
		t.Fatal(e)
	}
}
