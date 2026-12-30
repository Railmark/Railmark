package database

import (
	"strings"
	"testing"

	"railmark/internal/automation/capability/contract"
)

// Called only by TestLocalServers/postgres against its own disposable cluster.
func testPostgresViews(t *testing.T, run func(string), b contract.Binding) {
	t.Helper()
	const options = " WITH (security_invoker=true, security_barrier=true) "
	const projection = "SELECT id, status FROM public.orders"
	p := New("postgres")
	b.Config = strings.Replace(b.Config, `"orders"`, `"order_summary"`, 1)
	run("CREATE VIEW order_summary" + options + "AS " + projection)
	run("GRANT SELECT ON order_summary TO reader")
	if err := p.Verify(t.Context(), b); err != nil {
		t.Fatal("view verification", err)
	}
	if out, err := p.Execute(t.Context(), b, request("O-42")); err != nil || out.Value != `{"status":"paid"}` {
		t.Fatalf("view lookup: %+v %v", out, err)
	}
	reject := func(name string) {
		t.Helper()
		if err := p.Verify(t.Context(), b); err != denied {
			t.Errorf("%s: expected rejected verification, got %v", name, err)
		}
		if out, err := p.Execute(t.Context(), b, request("O-42")); err != denied || out != (contract.Observation{}) {
			t.Errorf("%s: stale view authorization returned %+v %v", name, out, err)
		}
	}
	run("ALTER VIEW order_summary SET (security_invoker=false)")
	reject("definer")
	run("ALTER VIEW order_summary SET (security_invoker=true, security_barrier=false)")
	reject("no barrier")
	run("ALTER VIEW order_summary SET (security_barrier=true)")
	run("REVOKE SELECT (status) ON orders FROM reader")
	reject("no base permission")
	run("GRANT SELECT (status) ON orders TO reader")
	run("ALTER TABLE orders ENABLE ROW LEVEL SECURITY")
	reject("row policy")
	run("ALTER TABLE orders DISABLE ROW LEVEL SECURITY")
	for _, query := range []string{
		"SELECT id, upper(status) AS status FROM orders",
		"SELECT id, status FROM orders WHERE true",
		"SELECT id, status FROM orders WHERE random() > 0",
		"SELECT o.id, o.status FROM orders o JOIN orders x ON o.id=x.id",
		"SELECT id, status FROM orders LIMIT 1",
		"SELECT id, private_note::text AS status FROM orders",
	} {
		run("CREATE OR REPLACE VIEW order_summary" + options + "AS " + query)
		reject(query)
	}
	run("CREATE OR REPLACE VIEW order_summary" + options + "AS " + projection)
	run("REVOKE SELECT ON order_summary FROM reader")
	reject("no view permission")
}
