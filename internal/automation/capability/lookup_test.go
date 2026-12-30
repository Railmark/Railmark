package capability

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestCapabilityApprovedFieldMapping(t *testing.T) {
	ctx := t.Context()
	dbCalls := 0
	provider := &fakeProvider{read: func(_ context.Context, b Binding, r Request) (Observation, error) {
		if b.Capability == "web.read" {
			return Observation{Value: `{"status":"O-42"}`}, nil
		}
		dbCalls++
		if !strings.Contains(string(r.Input), `"id":"O-42"`) {
			t.Fatal("wrong bound parameter")
		}
		return Observation{Value: `{"status":"pending"}`}, nil
	}}
	m := fakeBroker(t, provider, t.TempDir(), "demo")
	var plan Plan
	plan.Identity = Identity{SessionID: "s", ActorID: "2", RunID: "r", StageID: "stage", Engine: "codex", RequirementID: 3}
	for _, b := range []Binding{
		{ID: "page", Label: "Page", Environment: "test", Provider: "ego", Capability: "web.read", Endpoint: "https://example.test", Config: `{"view":"lookup-order","selector":"#id"}`},
		{ID: "orders", Label: "Orders", Environment: "test", Provider: "mysql", Capability: "db.read", Endpoint: "localhost:3306", Config: `{"table":"orders","keyColumn":"id","valueColumn":"state","template":"lookup-order","parameter":"id"}`},
	} {
		if e := m.Update(ctx, Command{Action: "bind", Binding: Form{Binding: b, Password: map[string]string{"mysql": "temporary"}[b.Provider]}}); e != nil {
			t.Fatal(e)
		}
		if e := m.Update(ctx, Command{Action: "verify", ID: b.ID, Revision: 1}); e != nil {
			t.Fatal(e)
		}
		plan.Bot = append(plan.Bot, Choice{Capability: b.Capability, Target: b.ID})
	}
	plan.Node = plan.Bot
	allow := false
	confirm := func(_ string, start bool) (bool, bool) { return start || allow, false }
	ticket, e := m.Authorize(ctx, plan, always, confirm)
	if e != nil {
		t.Fatal(e)
	}
	g, e := m.Take(ticket, plan.Identity)
	if e != nil {
		t.Fatal(e)
	}
	request := func(ref string) (string, error) {
		return g.Call(ctx, "db.read", inputBytes(Request{Version: 1, Capability: "db.read", Target: "orders",
			Input: inputBytes(map[string]any{"query": "lookup-order", "params": map[string]string{"id": ref}})}), nil)
	}
	if _, e = request("O-42"); e == nil {
		t.Fatal("literal bypassed dependency")
	}
	if _, e = request("$local:unknown"); e == nil {
		t.Fatal("missing observation")
	}
	raw, e := g.Call(ctx, "web.read", []byte(`{"version":1,"capability":"web.read","target":"page","input":{"view":"lookup-order","params":{}}}`), nil)
	var state struct{ LookupRef string }
	if e != nil || json.Unmarshal([]byte(raw), &state) != nil || !strings.HasPrefix(state.LookupRef, "$local:") || strings.Contains(raw, "O-42") {
		t.Fatal(raw, e)
	}
	if _, e = request(state.LookupRef); e != Denied || dbCalls != 0 {
		t.Fatal("operator rejection", e)
	}
	allow = true
	result, e := request(state.LookupRef)
	if e != nil || strings.Contains(result, "pending") || dbCalls != 1 {
		t.Fatal("approved lookup", result, e, dbCalls)
	}
	key := Choice{Capability: "web.read", Target: "page"}
	item := g.captures[key]
	item.environment = "production"
	g.captures[key] = item
	if _, e = request(state.LookupRef); e == nil || dbCalls != 1 {
		t.Fatal("cross environment")
	}
	item.environment = "test"
	item.Source.ObservedAt = time.Now().Add(-time.Minute)
	g.captures[key] = item
	if _, e = request(state.LookupRef); e == nil || dbCalls != 1 {
		t.Fatal("stale source")
	}
}
