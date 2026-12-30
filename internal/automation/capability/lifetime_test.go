package capability

import (
	"context"
	"testing"
	"time"
)

func TestCapabilityPausedCallAndRevoke(t *testing.T) {
	p := new(fakeProvider)
	m := fakeBroker(t, p, t.TempDir(), "scope")
	bindTest(t, m, "orders", 0)
	cfg := plan()
	token, err := m.Authorize(t.Context(), cfg, always, approved)
	if err != nil {
		t.Fatal(err)
	}
	g, err := m.Take(token, cfg.Identity)
	if err != nil {
		t.Fatal(err)
	}
	ctx, closeTurn := g.Link(t.Context())
	defer closeTurn()
	command := func(op string) {
		t.Helper()
		if err := m.Control(Command{ID: g.visible.ID, Action: op}, approved); err != nil {
			t.Fatal(err)
		}
	}
	command("pause")
	timer, cancel := context.WithTimeout(ctx, 20*time.Millisecond)
	defer cancel()
	if _, err := g.Call(timer, "web.read", []byte(testRead), nil); err != Interrupted || p.calls != 0 {
		t.Fatal("paused call was dispatched", err, p.calls)
	}
	command("resume")
	if _, err = g.Call(ctx, "web.read", []byte(testRead), nil); err != nil || p.calls != 1 {
		t.Fatal("resume", err, p.calls)
	}
	command("takeover")
	command("revoke")
	select {
	case <-ctx.Done():
	case <-time.After(2 * time.Second):
		t.Fatal("revocation did not stop model")
	}
	if err := g.Await(t.Context()); err != Interrupted {
		t.Fatal("revoked grant still active")
	}
}

func TestCapabilityRefreshRevokesRemovedProvider(t *testing.T) {
	p := new(fakeProvider)
	m := fakeBroker(t, p, t.TempDir(), "disable")
	bindTest(t, m, "orders", 0)
	g := grantTest(t, m)
	before := m.providers
	m.Refresh(Registry{})
	m.Refresh(before)
	if g.Valid(t.Context()) || g.Await(t.Context()) == nil {
		t.Fatal("disabled provider retained authorization")
	}
	state, err := m.Snapshot(t.Context())
	if err != nil || len(state.Bindings) != 1 || state.Bindings[0].Verified || len(state.Grants) != 0 {
		t.Fatal("re-enabled provider requires re-verification", err, state)
	}
}
