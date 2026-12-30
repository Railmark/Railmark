package database

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"railmark/internal/automation/capability/contract"
)

const template = `{"table":"orders","keyColumn":"id","valueColumn":"status"}`

func fixture(t *testing.T) contract.Binding {
	t.Helper()
	path := filepath.Join(t.TempDir(), "订单 1.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	_, err = db.Exec(`
	CREATE TABLE orders(id text collate nocase, status text, password text);
	INSERT INTO orders VALUES ('O-42','已支付','hidden'), ('O-43',NULL,NULL), ('O-44','one',NULL),
	('O-44','two',NULL), ('O-45',printf('%100000d', 1),NULL),
	('O-46','password=private',NULL), ('O-47','me@example.com',NULL);
	CREATE VIEW report AS SELECT id,status FROM orders;`)
	if err != nil {
		t.Fatal(err)
	}
	return contract.Binding{ID: "orders-test", Capability: "db.read", Provider: "sqlite", Endpoint: path, Config: template, Verified: true}
}

func request(key string) contract.Request {
	return contract.Request{Version: 1, Target: "orders-test", Capability: "db.read",
		Input: []byte(`{"query":"order-status","params":{"orderId":"` + key + `"}}`)}
}

func TestSQLiteLookup(t *testing.T) {
	b := fixture(t)
	p := New("sqlite")
	before, err := os.ReadFile(b.Endpoint)
	if err != nil {
		t.Fatal(err)
	}
	if err = p.Verify(t.Context(), b); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		key    string
		result contract.Observation
		err    error
	}{
		{"O-42", contract.Observation{Value: `{"status":"已支付"}`}, nil},
		{"o-42", contract.Observation{Empty: true}, nil},
		{"O-43", contract.Observation{Empty: true}, nil},
		{"O-44", contract.Observation{Truncated: true}, nil},
		{"O-45", contract.Observation{Truncated: true}, nil},
		{"O-46", contract.Observation{}, denied},
		{"O-47", contract.Observation{}, denied},
	} {
		got, err := p.Execute(t.Context(), b, request(tc.key))
		if !errors.Is(err, tc.err) || got != tc.result {
			t.Errorf("%s: %+v %v", tc.key, got, err)
		}
	}
	after, err := os.ReadFile(b.Endpoint)
	if err != nil || string(before) != string(after) {
		t.Fatal("database changed")
	}
}

func TestSQLiteReadOnlyURI(t *testing.T) {
	b := fixture(t)
	name := "订单 # %.db"
	if runtime.GOOS != "windows" {
		name += "?mode=rw"
	}
	path := filepath.Join(filepath.Dir(b.Endpoint), name)
	if err := os.Rename(b.Endpoint, path); err != nil {
		t.Fatal(err)
	}
	b.Endpoint = path
	got, err := New("sqlite").Execute(t.Context(), b, request("O-42"))
	if err != nil || got.Value != `{"status":"已支付"}` {
		t.Fatal(got, err)
	}
	db, err := fileDB(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	// Test file only. Even with the session guard disabled, the file handle
	// itself must be unable to write.
	if _, err = db.Exec("PRAGMA query_only=OFF"); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("INSERT INTO orders(id) VALUES('blocked')"); err == nil {
		t.Fatal("writable handle")
	}
}

func TestScopeAndInput(t *testing.T) {
	b := fixture(t)
	p := New("sqlite")
	for _, conf := range []string{
		strings.Replace(template, "orders", "report", 1),
		strings.Replace(template, "orders", "unknown", 1),
		strings.Replace(template, "status", "password", 1),
		strings.Replace(template, "status", "unavailable", 1),
		strings.Replace(template, "status", "status, password", 1),
		strings.Replace(template, "id", "ID", 1),
		`{"table":"orders","keyColumn":"id","valueColumn":"status","sql":"SELECT 1"}`,
		`{"table":"orders","table":"orders","keyColumn":"id","valueColumn":"status"}`,
	} {
		b.Config = conf
		if err := p.Verify(t.Context(), b); err == nil {
			t.Errorf("accepted %s", conf)
		}
	}
	b.Config = template
	for _, input := range []string{
		`{"query":"other","params":{"orderId":"O-42"}}`,
		`{"query":"order-status","params":{"orderId":"O-42","hidden":"x"}}`,
		`{"query":"order-status","params":{"orderId":"123","orderId":"O-42"}}`,
		`{"query":"order-status","params":{"orderId":"O-42"},"sql":"SELECT 1"}`,
		`{"query":"order-status","params":{"orderId":42}}`,
		`{"query":"order-status","params":{"orderId":"O-42"}} {}`,
	} {
		r := request("")
		r.Input = []byte(input)
		if got, err := p.Execute(t.Context(), b, r); err == nil || got.Value != "" {
			t.Fatalf("accepted %s", input)
		}
	}
	b.Verified = false
	if _, err := p.Execute(t.Context(), b, request("O-42")); err != denied {
		t.Fatal(err)
	}
	b.Verified = true
	for _, change := range []func(*contract.Request){
		func(r *contract.Request) { r.Version = 2 },
		func(r *contract.Request) { r.Target = "other" },
		func(r *contract.Request) { r.Capability = "web.read" },
	} {
		r := request("O-42")
		change(&r)
		if _, err := p.Execute(t.Context(), b, r); err != denied {
			t.Fatal(err)
		}
	}
}

func TestTemplateAndCancellation(t *testing.T) {
	b := fixture(t)
	b.Config = `{"table":"orders","keyColumn":"id","valueColumn":"status","template":"by-key","parameter":"key"}`
	r := request("O-42")
	p := New("sqlite")
	if _, err := p.Execute(t.Context(), b, r); err == nil {
		t.Fatal("wrong template accepted")
	}
	r.Input = []byte(`{"query":"by-key","params":{"key":"O-42"}}`)
	if v, err := p.Execute(t.Context(), b, r); err != nil || v.Value == "" {
		t.Fatal(err)
	}
	ctx, stop := context.WithCancel(t.Context())
	stop()
	if _, err := p.Execute(ctx, b, r); err != context.Canceled {
		t.Fatal(err)
	}
	ctx, stop = context.WithDeadline(t.Context(), time.Now().Add(-time.Millisecond))
	defer stop()
	if _, err := p.Execute(ctx, b, r); err != context.DeadlineExceeded {
		t.Fatal(err)
	}
	b.Endpoint = filepath.Join(t.TempDir(), "not-an-existing-db")
	if err := p.Verify(t.Context(), b); err == nil || strings.Contains(err.Error(), b.Endpoint) {
		t.Fatal("path disclosed")
	}
	if _, err := os.Stat(b.Endpoint); !os.IsNotExist(err) {
		t.Fatal("missing file unexpectedly created")
	}
}

func TestServerLimits(t *testing.T) {
	for _, addr := range []string{"https://localhost:3306", "127.0.0.1:0", "localhost", "db.example:1234", "[::2]:5432", "127.0.0.1:3306/test"} {
		if _, _, err := localAddress(addr); err == nil {
			t.Error(addr)
		}
	}
	for _, addr := range []string{"localhost:3306", "[::1]:5432", "127.0.0.1:5432"} {
		if _, _, err := localAddress(addr); err != nil {
			t.Error(addr)
		}
	}
	for _, kind := range []string{"SELECT", "USAGE", "SELECT (id, status)"} {
		if !grantAllowed("GRANT " + kind + " ON test.orders TO user") {
			t.Error(kind)
		}
	}
	for _, grant := range []string{"GRANT ALL ON *.* TO user", "GRANT SELECT, UPDATE ON test.orders TO user",
		"GRANT SELECT ON test.orders TO user WITH GRANT OPTION", "GRANT role TO user"} {
		if grantAllowed(grant) {
			t.Error(grant)
		}
	}
}
