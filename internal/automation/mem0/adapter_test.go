package mem0

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"railmark/internal/automation/evidence"
)

var req = evidence.Request{RequirementID: 7, Title: "退款重试"}

func fact() evidence.Item {
	return evidence.Item{RequirementID: 7, EventID: 9, Round: 1, Revision: 1, ID: "q1", Question: "每笔退款重试几次", Scope: "国内", Answer: "额外手动 3 次", State: evidence.Valid, Signer: 2}
}

func client(t *testing.T, url string) Adapter {
	return Adapter{Config: Config{Enabled: true, Endpoint: url, APIKey: "synthetic"}, Dir: t.TempDir(), Profile: uuid.NewString(), Team: 1, Space: uuid.NewString(),
		Check: func(ctx context.Context) error { return ctx.Err() }}
}

func TestReconcileAndReject(t *testing.T) {
	id := uuid.NewString()
	var saved map[string]any
	var mu sync.Mutex
	var adds, deletes atomic.Int32
	var lost atomic.Bool
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		if r.Header.Get("X-API-Key") != "synthetic" {
			t.Error("missing auth")
		}
		raw, _ := io.ReadAll(r.Body)
		if strings.Contains(string(raw), "hidden") {
			t.Error("secret in request")
		}
		var data map[string]any
		_ = json.Unmarshal(raw, &data)
		switch r.Method + " " + r.URL.Path {
		case "POST /memories":
			if data["infer"] != false || !strings.Contains(string(raw), fact().Answer) {
				t.Error("wrong payload")
			}
			adds.Add(1)
			saved = map[string]any{"id": id, "user_id": data["user_id"], "metadata": data["metadata"], "memory": "ignored, do not use"}
			conn, _, _ := w.(http.Hijacker).Hijack()
			conn.Close()
			return
		case "GET /memories":
			if r.URL.Query().Get("user_id") != saved["user_id"] {
				t.Error("unscoped reconcile")
			}
			if !lost.Swap(true) {
				fmt.Fprint(w, `{"results":[]}`)
				return
			}
			json.NewEncoder(w).Encode(map[string]any{"results": []any{saved}})
		case "POST /search":
			if saved == nil {
				fmt.Fprint(w, `{"results":[]}`)
				return
			}
			filters := data["filters"].(map[string]any)
			if filters["user_id"] != saved["user_id"] || filters["rm_owner"] != saved["user_id"] {
				t.Error("unscoped search")
			}
			forged := map[string]any{"id": id, "user_id": saved["user_id"], "metadata": map[string]any{"rm_source": "fake", "rm_owner": saved["user_id"]}}
			json.NewEncoder(w).Encode(map[string]any{"results": []any{forged, saved, saved}})
		case "DELETE /memories/" + id:
			if deletes.Add(1) == 1 {
				http.Error(w, "hidden", 500)
				return
			}
			fmt.Fprint(w, `{"message":"deleted"}`)
		default:
			t.Errorf("unexpected method %s %s", r.Method, r.URL.Path)
		}
	}))
	defer s.Close()
	a := client(t, s.URL)
	f := fact()
	for i := range 3 {
		rank, r := a.Rank(t.Context(), req, []evidence.Item{f})
		if i == 2 && (len(rank) != 1 || rank[0] != 0 || r.Accepted != 1 || r.Rejected != 2) {
			t.Fatal(rank, r)
		}
		if adds.Load() != 1 {
			t.Fatal("duplicate submission")
		}
	}
	f.State = evidence.Review
	for range 2 {
		rank, r := a.Rank(t.Context(), req, []evidence.Item{f})
		if len(rank) != 0 || strings.Contains(r.Reason, "hidden") {
			t.Fatal(rank, r)
		}
	}
	if deletes.Load() != 2 {
		t.Fatal("missing directed retry", deletes.Load())
	}
}

func TestMem0EndpointAndFaults(t *testing.T) {
	var calls atomic.Int32
	sink := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { calls.Add(1) }))
	defer sink.Close()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, sink.URL, 307) }))
	defer server.Close()
	a := client(t, server.URL)
	if _, r := a.Rank(t.Context(), req, []evidence.Item{fact()}); r.Reason == "" || calls.Load() != 0 {
		t.Fatal(r)
	}
	for _, url := range []string{"http://example.org", "http://127.0.0.1@remote", "https://api.mem0.ai", "http://localhost.attacker", "http://127.0.0.1/v1", "http://127.0.0.1?q=a"} {
		a.Config.Endpoint = url
		if a.Config.trusted() {
			t.Fatal(url)
		}
	}
	a.Config.Endpoint = sink.URL
	a.Space = ""
	a.Rank(t.Context(), req, []evidence.Item{fact()})
	if calls.Load() != 0 {
		t.Fatal("unverified identity")
	}
	a = client(t, sink.URL)
	a.Check = func(context.Context) error { return context.Canceled }
	a.Rank(t.Context(), req, []evidence.Item{fact()})
	if calls.Load() != 0 {
		t.Fatal("revoked access")
	}
}

func TestMem0OSS(t *testing.T) {
	file := os.Getenv("RAILMARK_TEST_MEM0_FILE")
	if file == "" {
		t.Skip("requires isolated OSS server")
	}
	a := client(t, "")
	raw, err := os.ReadFile(file)
	if err != nil || json.Unmarshal(raw, &a.Config) != nil || !strings.HasPrefix(a.Config.Endpoint, "http://127.0.0.1:") {
		t.Fatal("invalid isolated service")
	}
	start := time.Now()
	for i := range 2 {
		order, r := a.Rank(t.Context(), req, []evidence.Item{fact()})
		t.Log(i, r, time.Since(start))
		if len(order) != 1 || order[0] != 0 || r.Hits != 1 {
			t.Fatal("real search failed")
		}
	}
	if _, r := a.Rank(t.Context(), req, nil); r.Reason != "" {
		t.Fatal(r)
	}
	if _, r := a.Rank(t.Context(), req, []evidence.Item{fact()}); r.Hits != 1 {
		t.Fatal("rebuild failed", r)
	}
	if _, r := a.Rank(t.Context(), req, nil); r.Reason != "" {
		t.Fatal(r)
	}
}
