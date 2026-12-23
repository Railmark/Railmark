package mem0

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"railmark/internal/automation/evidence"
)

func TestMemoryWireRestrictions(t *testing.T) {
	var writes, queries atomic.Int32
	var revoke atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		for _, bad := range []string{"PRIVATE", "REVIEWED_OUT", "UNSIGNED", "/Users", "src/private.go"} {
			if strings.Contains(string(raw), bad) {
				t.Errorf("%s on %s", bad, r.URL.Path)
			}
		}
		switch r.URL.Path {
		case "/memories":
			writes.Add(1)
			fmt.Fprint(w, `{"results":[{"id":"d303e343-e8a2-4ff4-a594-d8d275714398"}]}`)
		case "/search":
			queries.Add(1)
			fmt.Fprint(w, `{"results":[]}`)
		default:
			t.Error(r.URL.Path)
		}
	}))
	defer server.Close()
	a := client(t, server.URL)
	safe := fact()
	unsafe := safe
	unsafe.Answer = `阅读 src/private.go:21 和 C:\PRIVATE\main.go`
	review := safe
	review.State = evidence.Review
	review.Answer = "REVIEWED_OUT"
	pending := safe
	pending.State = evidence.Pending
	pending.Answer = "UNSIGNED"
	r := req
	r.Title = "出错 /Users/PRIVATE/project"
	r.Children = []evidence.ChildRequirement{{Title: "PRIVATE"}}
	a.Rank(t.Context(), r, []evidence.Item{safe, unsafe, review, pending})
	if writes.Load() != 1 || queries.Load() != 0 {
		t.Fatal("unsafe title searched or wrong set of facts stored", writes.Load(), queries.Load())
	}
	r.Title = "退款流程"
	a.Rank(t.Context(), r, []evidence.Item{safe})
	if queries.Load() != 1 {
		t.Fatal("safe query did not reach external service")
	}
	// Revoke after authorization to sync but before the next outgoing HTTP call.
	a.Check = func(context.Context) error {
		if revoke.Swap(true) {
			return errors.New("revoked")
		}
		return nil
	}
	a.Rank(t.Context(), r, []evidence.Item{safe})
	if queries.Load() != 1 || writes.Load() != 1 {
		t.Fatal("still reached service after revocation")
	}
}
