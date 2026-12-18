package mem0

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"railmark/internal/automation/evidence"
)

func TestSeparateRegisteredSpaces(t *testing.T) {
	var mu sync.Mutex
	records := map[string]map[string]any{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		switch r.Method + " " + r.URL.Path {
		case "POST /memories":
			owner := body["user_id"].(string)
			if records[owner] != nil {
				t.Error("reused identity")
			}
			records[owner] = map[string]any{"id": uuid.NewString(), "user_id": owner, "metadata": body["metadata"], "memory": "not evidence"}
			json.NewEncoder(w).Encode(map[string]any{"results": []any{records[owner]}})
		case "POST /search":
			all := []any{}
			for _, v := range records {
				all = append(all, v)
			}
			json.NewEncoder(w).Encode(map[string]any{"results": all})
		default:
			t.Error("unexpected route")
		}
	}))
	defer server.Close()
	a := client(t, server.URL)
	for i := range 4 {
		switch i {
		case 1:
			a.Profile = uuid.NewString()
		case 2:
			a.Team++
		case 3:
			a.Space = uuid.NewString()
		}
		order, r := a.Rank(t.Context(), req, []evidence.Item{fact()})
		if len(order) != 1 || r.Accepted != 1 || r.Rejected != i {
			t.Fatal(i, order, r)
		}
	}
}

func TestMemoryTimeoutAndExclusions(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(70 * time.Millisecond)
		fmt.Fprintln(w, `{"results":[]}`)
	}))
	defer srv.Close()
	a := client(t, srv.URL)
	a.Timeout = 25 * time.Millisecond
	if _, r := a.Rank(t.Context(), req, []evidence.Item{fact()}); r.Reason == "" || r.Accepted != 0 {
		t.Fatal(r)
	}
	a = client(t, srv.URL)
	for _, body := range []string{"api_key = hidden", "密钥：测试占位", "person@example.org", "func DoWork() { return }", "```go"} {
		f := fact()
		f.Answer = body
		if _, r := a.Rank(t.Context(), req, []evidence.Item{f}); r.Rejected != 1 {
			t.Error("sensitive fact was not filtered", r)
		}
	}
}
