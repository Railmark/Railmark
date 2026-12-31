package workflow

import (
	"context"
	"strings"
	"testing"

	"railmark/internal/automation"
	"railmark/internal/desktop/cloud"
	"railmark/internal/desktop/git"
)

func TestSignedAnswersMustStillMatchAtOutboundBoundary(t *testing.T) {
	f := newCodeFixture(t)
	a := New(f.ops)
	g := f.ops
	questions := []cloud.HandoffQuestion{{ID: "q1", Question: "上限", Impact: "国内", Required: true, Revision: 1, Answer: "3 次", AnswerState: "confirmed", AnswerActorID: 2}}
	source := cloud.Source{Title: "RefundRetry 退款", Scope: "国内", Acceptance: "失败后允许重试"}
	m := newCloudAuthMock(t, 10, f.id, 42, "backend", "main", source.Title, source.Scope, "", source.Acceptance, nil, questions)
	scope := m.scope("prof-a", 10, 1, "u1")
	req, binding := f.cloudTarget(t, scope, 10, 42)
	m.bindTarget(&req)
	m.bindSession(t, a, g, scope, 10, "tok-u1", []git.GitBinding{binding})
	_, err := withCloudCodeTask(t.Context(), a, req, "edit", func(ctx context.Context, _ string, task automation.Task) (bool, error) {
		if len(task.Items) != 1 || task.Items[0].Answer != "3 次" {
			t.Fatal("missing original signed answer")
		}
		questions[0].Answer = "2 次"
		m.mu.Lock()
		m.setHandoff(f.id, 1, 2, 1, source, questions, "confirmed")
		m.mu.Unlock()
		return false, task.Check(ctx)
	})
	if err == nil || !strings.Contains(err.Error(), "签署") {
		t.Fatalf("accepted obsolete signed fact: %v", err)
	}
}
