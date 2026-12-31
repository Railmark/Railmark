package capabilities

import (
	"context"
	"database/sql"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"

	cap "railmark/internal/automation/capability"
	"railmark/internal/automation/capability/drivers"
)

// Opt in to an installed browser. Only a throwaway order and a loopback GET
// participate. The handler returns HTML, never an authenticated user page.
func TestLocalOrderComparisonE2E(t *testing.T) {
	provider := os.Getenv("RAILMARK_ORDER_BROWSER")
	if provider != "ego" && provider != "playwright" {
		t.Skip("set RAILMARK_ORDER_BROWSER to ego or playwright")
	}
	var visits atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" || r.URL.Path != "/orders/O-42" || r.Header.Get("Cookie") != "" {
			http.Error(w, "unexpected", 403)
			return
		}
		visits.Add(1)
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write([]byte(`<!doctype html><p id="payment">已支付</p>`))
	}))
	defer server.Close()
	path := filepath.Join(t.TempDir(), "orders.sqlite")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec(`create table orders(id text primary key, state text);insert into orders values('O-42','paid')`); err != nil {
		t.Fatal(err)
	}
	m, err := cap.Open(t.TempDir(), "local-compare", capabilityProviders(), drivers.Close)
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	ctx := t.Context()
	for _, b := range []cap.Binding{
		{ID: "orders-web", Label: "Web", Provider: provider, Capability: "web.read", Endpoint: server.URL + "/orders/{orderId}", Environment: "test", Config: `{"view":"order-status","selector":"#payment"}`},
		{ID: "orders-db", Label: "Orders", Provider: "sqlite", Capability: "db.read", Endpoint: path, Environment: "test", Config: `{"table":"orders","keyColumn":"id","valueColumn":"state"}`},
	} {
		if e := m.Update(ctx, cap.Command{Action: "bind", Binding: cap.Form{Binding: b}}); e != nil {
			t.Fatalf("%s: bind %v", b.ID, e)
		}
		if e := m.Update(ctx, cap.Command{Action: "verify", ID: b.ID, Revision: 1}); e != nil {
			t.Fatalf("%s: verify %v", b.ID, e)
		}
	}
	if visits.Load() != 0 {
		t.Fatal("verification read business rows")
	}
	check := func(c context.Context) error { return c.Err() }
	w, r, e := m.Compare(ctx, "orders-web", 2, "orders-db", 2, "O-42", check)
	if e != nil {
		t.Fatal("compare", e)
	}
	if got := compareOrderStatuses(w, r); got != "match" || visits.Load() != 1 {
		t.Fatal(got, visits.Load())
	}
	if _, _, e = m.Compare(ctx, "orders-web", 1, "orders-db", 2, "O-42", check); e == nil || visits.Load() != 1 {
		t.Fatal("stale binding was used")
	}
	t.Logf("%s + SQLite order O-42 matched, no reads for stale binding", provider)
}
