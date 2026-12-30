package capability

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"
)

type fakeProvider struct {
	verifyErr error
	calls     int
	read      func(context.Context, Binding, Request) (Observation, error)
}

func (p *fakeProvider) Verify(_ context.Context, b Binding) error {
	if b.Secret == "" && b.Provider == "mysql" {
		return Denied
	}
	return p.verifyErr
}
func (p *fakeProvider) Execute(ctx context.Context, b Binding, r Request) (Observation, error) {
	p.calls++
	if p.read != nil {
		return p.read(ctx, b, r)
	}
	return Observation{Value: `{"status":"pending"}`, Snapshot: "s1", Ref: "r1"}, nil
}
func fakeBroker(t *testing.T, p *fakeProvider, dir, scope string) *Broker {
	t.Helper()
	reg := Registry{
		"ego":   {Provider: p, Capabilities: []string{"web.read", "web.interact"}, Available: true},
		"mysql": {Provider: p, Capabilities: []string{"db.read"}, Available: true},
	}
	m, err := Open(dir, scope, reg, func(string) {})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(m.Close)
	return m
}
func bindTest(t *testing.T, m *Broker, id string, revision int64) Binding {
	t.Helper()
	b := Binding{ID: id, Label: "Test", Environment: "test", Endpoint: "https://orders.test/{orderId}", Provider: "ego", Capability: "web.interact", Config: `{"view":"order-status","selector":"#status"}`}
	secret := ""
	if id == "orders-db" {
		b.Endpoint = "localhost:3306"
		b.Provider = "mysql"
		b.Capability = "db.read"
		b.Config = `{"table":"private_orders","user":"reader"}`
		secret = "private-password"
	}
	if e := m.Update(t.Context(), Command{Action: "bind", Binding: Form{Binding: b, Password: secret}, Revision: revision}); e != nil {
		t.Fatal(e)
	}
	if e := m.Update(t.Context(), Command{Action: "verify", ID: b.ID, Revision: revision + 1}); e != nil {
		t.Fatal(e)
	}
	b.Revision = revision + 2
	return b
}
func plan() Plan {
	all := []Choice{{Capability: "web.read", Target: "orders"}, {Capability: "web.interact", Target: "orders"}}
	return Plan{Identity: Identity{SessionID: "s", ActorID: "1", StageID: "x", Engine: "pi", RunID: "r", RequirementID: 1}, Bot: all, Node: append([]Choice{}, all...)}
}
func always(context.Context) error       { return nil }
func approved(string, bool) (bool, bool) { return true, false }
func grantTest(t *testing.T, m *Broker) *Grant {
	t.Helper()
	id, e := m.Authorize(t.Context(), plan(), always, approved)
	if e != nil {
		t.Fatal(e)
	}
	g, e := m.Take(id, plan().Identity)
	if e != nil {
		t.Fatal(e)
	}
	return g
}

const testRead = `{"version":1,"capability":"web.read","target":"orders","input":{"view":"order-status","params":{"orderId":"O-42"}}}`
const testAct = `{"version":1,"capability":"web.interact","target":"orders","input":{"action":"click","snapshot":"s1","ref":"r1"}}`

func TestCapabilityBrokerScopes(t *testing.T) {
	p := &fakeProvider{}
	dir := t.TempDir()
	m := fakeBroker(t, p, dir, "a")
	bindTest(t, m, "orders-db", 0)
	bindTest(t, m, "orders", 0)
	snap, e := m.Snapshot(t.Context())
	if e != nil || len(snap.Bindings) != 2 {
		t.Fatal(e, snap)
	}
	asJSON, _ := json.Marshal(snap)
	if strings.Contains(string(asJSON), "private") || strings.Contains(string(asJSON), "localhost") {
		t.Fatal("binding details leaked")
	}
	persisted, err := os.ReadFile(dir + "/automation/capabilities.sqlite3")
	if err != nil || strings.Contains(string(persisted), "private-password") {
		t.Fatal("password persisted", err)
	}
	other := fakeBroker(t, p, dir, "b")
	alt, e := other.Snapshot(t.Context())
	if e != nil || len(alt.Bindings) > 0 {
		t.Fatal(e)
	}
	m.Clear()
	if e := m.Update(t.Context(), Command{Action: "verify", ID: "orders-db", Revision: 2}); !errors.Is(e, Denied) {
		t.Fatal(e)
	}
	if e := m.Update(t.Context(), Command{Action: "verify", ID: "orders-db", Revision: 3, Secret: "new"}); e != nil {
		t.Fatal(e)
	}
	if e := m.Update(t.Context(), Command{Action: "unbind", ID: "orders-db", Revision: 4}); e != nil {
		t.Fatal(e)
	}
	e = m.Update(t.Context(), Command{Action: "bind", Binding: Form{Binding: Binding{ID: "orders-db", Provider: "mysql", Environment: "test", Capability: "db.read", Endpoint: "localhost:3306", Label: "test", Config: "{}"}}})
	if e != Stale {
		t.Fatal("target resurrected", e)
	}
}
func TestCapabilityBrokerGrant(t *testing.T) {
	p := &fakeProvider{}
	m := fakeBroker(t, p, t.TempDir(), "a")
	bindTest(t, m, "orders", 0)
	who := plan()
	who.Node[1].Target = "unknown"
	if _, e := m.Authorize(t.Context(), who, always, approved); e != Denied {
		t.Fatal(e)
	}
	if _, e := m.Authorize(t.Context(), plan(), always, func(string, bool) (bool, bool) { return false, false }); e != Denied {
		t.Fatal(e)
	}
	id, e := m.Authorize(t.Context(), plan(), always, approved)
	if e != nil {
		t.Fatal(e)
	}
	stolen := plan().Identity
	stolen.StageID = "other"
	if _, e = m.Take(id, stolen); e != Denied {
		t.Fatal(e)
	}
	g, e := m.Take(id, plan().Identity)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = m.Take(id, plan().Identity); e != Denied {
		t.Fatal(e)
	}
	if _, e = g.Invoke(t.Context(), "web.interact", []byte(testAct)); e != Stale {
		t.Fatal(e)
	}
	if p.calls != 0 {
		t.Fatal("unapproved call")
	}
	out, e := g.Invoke(t.Context(), "web.read", []byte(testRead))
	if e != nil || strings.Contains(g.Project(out, e), "pending") {
		t.Fatal(e)
	}
	if e = m.Control(Command{ID: g.visible.ID, Action: "takeover"}, approved); e != nil {
		t.Fatal(e)
	}
	if _, e = g.Invoke(t.Context(), "web.read", []byte(testRead)); e != Busy {
		t.Fatal(e)
	}
	if e = m.Control(Command{ID: g.visible.ID, Action: "resume"}, approved); e != nil {
		t.Fatal(e)
	}
	if _, e = g.Invoke(t.Context(), "web.interact", []byte(testAct)); e != Stale {
		t.Fatal("old ref accepted", e)
	}
	bindTest(t, m, "orders", 2)
	if _, e = g.Invoke(t.Context(), "web.read", []byte(testRead)); e != Interrupted {
		t.Fatal(e)
	}
}
func TestCapabilityBrokerEffectsAndBudget(t *testing.T) {
	p := &fakeProvider{}
	dir := t.TempDir()
	for i := range 2 {
		m := fakeBroker(t, p, dir, "a")
		if i == 0 {
			bindTest(t, m, "orders", 0)
		} else {
			// Session-only interaction configuration must be rebound after a restart.
			bindTest(t, m, "orders", 2)
		}
		g := grantTest(t, m)
		if _, e := g.Invoke(t.Context(), "web.read", []byte(testRead)); e != nil {
			t.Fatal(e)
		}
		if _, e := g.Invoke(t.Context(), "web.interact", []byte(testAct)); (i == 0 && e != nil) || (i == 1 && e != Unknown) {
			t.Fatal(e)
		}
		if _, e := g.Invoke(t.Context(), "web.interact", []byte(testAct)); e != Unknown {
			t.Fatal(e)
		}
		if i == 1 {
			for range 17 {
				if _, e := g.Invoke(t.Context(), "web.read", []byte(testRead)); e != nil {
					t.Fatal(e)
				}
			}
			if _, e := g.Invoke(t.Context(), "web.read", []byte(testRead)); e != Limit {
				t.Fatal(e)
			}
		}
		m.Close()
	}
}
func TestCapabilityBrokerCancellation(t *testing.T) {
	started := make(chan struct{})
	p := &fakeProvider{read: func(ctx context.Context, _ Binding, _ Request) (Observation, error) {
		close(started)
		<-ctx.Done()
		return Observation{Value: "late"}, nil
	}}
	m := fakeBroker(t, p, t.TempDir(), "x")
	bindTest(t, m, "orders", 0)
	g := grantTest(t, m)
	done := make(chan error)
	go func() {
		out, e := g.Invoke(t.Context(), "web.read", []byte(testRead))
		if out.Value != "" {
			t.Error("late data")
		}
		done <- e
	}()
	<-started
	m.Cancel(g.secret)
	if e := <-done; e != Interrupted {
		t.Fatal(e)
	}
}
func TestCapabilityBrokerCompare(t *testing.T) {
	p := &fakeProvider{}
	m := fakeBroker(t, p, t.TempDir(), "x")
	bindTest(t, m, "orders", 0)
	bindTest(t, m, "orders-db", 0)
	if _, _, e := m.Compare(t.Context(), "orders", 2, "orders-db", 1, "O-42", always); e != Stale || p.calls > 0 {
		t.Fatal(e)
	}
	w, d, e := m.Compare(t.Context(), "orders", 2, "orders-db", 2, "O-42", always)
	if e != nil || w.Value == "" || d.Value == "" || p.calls != 2 {
		t.Fatal(e)
	}
}
func TestCapabilityBrokerDecode(t *testing.T) {
	var cmd Command
	if e := Decode([]byte(`{"action":"bind","binding":{"id":"orders","secret":"x"}}`), &cmd); e != nil || cmd.Binding.Password != "x" {
		t.Fatal(e)
	}
	for _, bad := range []string{
		strings.Replace(testRead, `"version":1`, `"version":1,"Version":1`, 1),
		strings.Replace(testRead, "orderId", "sql", 1) + "{}",
		strings.Replace(testRead, `"input"`, `"input":{},"input"`, 1),
		strings.Replace(testRead, `"target"`, `"Target"`, 1),
	} {
		if _, e := Parse([]byte(bad), "web.read"); e != Invalid {
			t.Fatal(bad, e)
		}
	}
}
