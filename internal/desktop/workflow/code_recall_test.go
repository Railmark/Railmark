package workflow

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"
)

func TestJointCommittedHistory(t *testing.T) {
	file := os.Getenv("RAILMARK_TEST_MEM0_FILE")
	if file == "" {
		t.Skip("requires isolated Mem0")
	}
	f := newCodeFixture(t)
	f.commit(t, "continue", "continued", 1)
	// Start a separate signed round. The original answer is no longer an input.
	f.event["revision"] = 2
	var qs []map[string]any
	for i := range 23 {
		qs = append(qs, map[string]any{"id": fmt.Sprintf("history-%02d", i), "question": fmt.Sprintf("归档项目%02d", i), "impact": "国内", "revision": 1, "required": true, "answerState": "empty"})
	}
	qs[22]["question"] = "RefundRetry 退款"
	f.event["questions"] = qs
	f.commit(t, "submit", "product", 1)
	for i, q := range qs {
		q["answerActorId"] = 2
		q["answerState"] = "confirmed"
		q["answer"] = fmt.Sprintf("资料编号%02d", i) + strings.Repeat("归档", 290)
	}
	qs[22]["answer"] = "退款核对方式" + strings.Repeat("RefundRetry 退款", 104)
	f.commit(t, "confirm", "confirmed", 2)
	f.commit(t, "continue", "continued", 1)
	baseline, err := f.run(t.Context(), "codex")
	checked(t, err)
	var c codeSettings
	data, err := os.ReadFile(file)
	checked(t, err)
	checked(t, json.Unmarshal(data, &c.Mem0))
	if !strings.HasPrefix(c.Mem0.Endpoint, "http://127.0.0.1:") {
		t.Fatal("not isolated")
	}
	f.config(t, c)
	start := time.Now()
	after, err := f.run(t.Context(), "claude")
	checked(t, err)
	t.Log("committed=23 first="+fmt.Sprint(strings.Contains(baseline, "history-22")), "after="+fmt.Sprint(strings.Contains(after, "history-22")), "bytes", len(baseline), len(after), "elapsed", time.Since(start))
	if strings.Contains(baseline, "history-22") || strings.Count(after, "history-22") != 1 || strings.Count(after, "退款核对方式") != 1 || strings.Contains(after, decision) || !strings.Contains(after, `"Round":2`) {
		t.Fatal("selection did not change")
	}
	f.input.Acceptance = "新验收内容"
	f.update(t)
	cleared, err := f.run(t.Context(), "claude")
	checked(t, err)
	if strings.Contains(cleared, "退款核对方式") || strings.Contains(cleared, "资料编号") {
		t.Fatal("obsolete answer")
	}
}

func TestCodeHistoryContainsNoPreviousAnswer(t *testing.T) {
	f := newCodeFixture(t)
	f.commit(t, "continue", "continued", 1)
	f.event["revision"] = 2
	f.event["questions"] = []any{map[string]any{"id": "pending", "revision": 1, "question": "跨境可否？", "impact": "跨境"}}
	f.commit(t, "submit", "product", 1)
	got, err := f.run(t.Context(), "codex")
	checked(t, err)
	if strings.Contains(got, decision) || !strings.Contains(got, `"Action":"continue"`) || !strings.Contains(got, `"Action":"submit"`) {
		t.Fatal("missing auditable transitions or leaked old answer")
	}
}
