package mem0

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"railmark/internal/automation/evidence"
)

func TestOSSRecallChangesSelection(t *testing.T) {
	path := os.Getenv("RAILMARK_TEST_MEM0_FILE")
	if path == "" {
		t.Skip("requires isolated OSS server")
	}
	a := client(t, "")
	raw, err := os.ReadFile(path)
	if err != nil || json.Unmarshal(raw, &a.Config) != nil || !strings.HasPrefix(a.Config.Endpoint, "http://127.0.0.1:") {
		t.Fatal("local service required")
	}
	var items []evidence.Item
	for i := range 22 {
		v := fact()
		v.ID = fmt.Sprint("other-", i)
		v.Question = fmt.Sprint("归档事项", i)
		v.Answer = strings.Repeat("归档", 290)
		items = append(items, v)
	}
	v := fact()
	v.Question = "退款重试"
	v.ID = "relevant-history"
	v.Answer = "退款重试仅在国内额外手动 3 次" + strings.Repeat("退款重试需满足以下条件。", 52)
	items = append(items, v)
	before := evidence.Prompt(req, items, nil, nil)
	start := time.Now()
	order, stats := a.Rank(t.Context(), req, items)
	after := evidence.Prompt(req, items, order, nil)
	t.Log("items", len(items), "hits", stats.Hits, "verified", stats.Accepted, "bytes", len(before), len(after), "elapsed", time.Since(start))
	if strings.Contains(before, v.ID) || strings.Count(after, v.ID) != 1 || strings.Count(after, v.Answer) != 1 || len(order) == 0 || order[0] != len(items)-1 {
		t.Fatal(order, stats)
	}
	if _, r := a.Rank(t.Context(), req, nil); r.Reason != "" {
		t.Fatal(r)
	}
}

func TestJournalNamespaceAndExpiry(t *testing.T) {
	a := client(t, "http://127.0.0.1:1")
	ns := func() string { return a.namespace() }
	prev := ns()
	a.Team++
	if prev == ns() {
		t.Fatal("team reused")
	}
	a.Timeout = time.Nanosecond
	if _, r := a.Rank(t.Context(), req, []evidence.Item{fact()}); r.Accepted != 0 || r.Reason == "" {
		t.Fatal(r)
	}
}
