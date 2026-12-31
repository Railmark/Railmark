//go:build desktopintegration

package workflow

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"railmark/internal/desktop"
)

func invokeCapabilityTest(ctx context.Context, a *Automation, method string, args []json.RawMessage) (any, error) {
	var scope, req, db, order string
	var wrev, drev int64
	if len(args) < 2 || json.Unmarshal(args[0], &scope) != nil || json.Unmarshal(args[1], &req) != nil {
		return nil, changed
	}
	if method == "Automation.CapabilityCenter" {
		return a.CapabilityCenter(ctx, scope, req)
	}
	if len(args) != 6 || json.Unmarshal(args[2], &wrev) != nil || json.Unmarshal(args[3], &db) != nil ||
		json.Unmarshal(args[4], &drev) != nil || json.Unmarshal(args[5], &order) != nil {
		return nil, changed
	}
	return a.CompareCapabilityStatus(ctx, scope, req, wrev, db, drev, order)
}

// The only substitutes here are WebView transport (a private test pipe) and
// synthetic data. The exported UI, Go host, Ego and SQLite execute for real.
func TestCapabilityDesktopExport(t *testing.T) {
	root := os.Getenv("RAILMARK_OFFLINE_EXPORT")
	if root == "" {
		t.Skip("provide RAILMARK_OFFLINE_EXPORT and a local Ego installation")
	}
	dbPath := filepath.Join(t.TempDir(), "fixture.sqlite")
	db, err := sql.Open("sqlite", dbPath)
	checked(t, err)
	_, err = db.Exec("create table orders(id text primary key, state text);insert into orders values('O-42','paid')")
	checked(t, err)
	checked(t, db.Close())
	var reads atomic.Int32
	mux := http.NewServeMux()
	mux.Handle("/", http.FileServer(http.Dir(root)))
	mux.HandleFunc("GET /orders/O-42", func(w http.ResponseWriter, r *http.Request) {
		reads.Add(1)
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write([]byte(`<main><span id="status">已支付</span></main>`))
	})
	server := httptest.NewServer(mux)
	defer server.Close()
	d := desktop.NewDesk(t.TempDir())
	defer d.Spaces.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 85*time.Second)
	defer cancel()
	runBridgeScript(t, ctx, d, "tests/browser/capability-desktop.mjs", server.URL, dbPath)
	if reads.Load() != 1 {
		t.Fatalf("expected only one business request, got %d", reads.Load())
	}
}
