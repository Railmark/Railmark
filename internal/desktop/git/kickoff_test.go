package git

import (
	"strings"
	"testing"

	"railmark/internal/railmark"
)

func TestKickoffLocal(t *testing.T) {
	f := newLab(t, true)
	f.write("retry.go", "package retry\nconst retryBudget = 3\n")
	f.write(".env", "retryBudget=foo")
	f.git("add", "retry.go", ".env")
	f.git("commit", "-m", "policy")
	f.write("retry.go", "local edit")
	before := f.git("status", "--porcelain")
	index := f.git("ls-files", "--stage")
	id := f.issue("main", "")
	lookup := func(scope string, req int64, branch, oid string) (string, error) {
		return f.g.KickoffEvidence(t.Context(), scope, f.dir.ProjectID, f.dir.ID, f.dir.Path, req, "frontend", branch, "retryBudget", oid)
	}
	head := f.git("rev-parse", "HEAD")
	for _, req := range []int64{id, 0} {
		s, e := lookup("local", req, "main", "")
		if e != nil || !strings.Contains(s, "retry.go") || !strings.Contains(s, head) || strings.Contains(s, ".env") || strings.Contains(s, "const ") {
			t.Fatalf("%v %s", e, s)
		}
	}
	for _, bad := range []struct {
		scope       string
		req         int64
		branch, oid string
	}{{"invalid", id, "main", ""}, {"local", id + 1, "main", ""}, {"local", id, "missing", ""}, {"local", id, "main", "old"}} {
		if s, e := lookup(bad.scope, bad.req, bad.branch, bad.oid); e == nil || s != "" {
			t.Fatal("invalid evidence", s)
		}
	}
	if f.git("status", "--porcelain") != before || f.git("ls-files", "--stage") != index || head != f.git("rev-parse", "HEAD") {
		t.Fatal("repository changed")
	}
}

func TestKickoffSaveOnce(t *testing.T) {
	f := newLab(t, true)
	ctx := t.Context()
	input := railmark.SaveRequirementInput{Title: "导入", State: "in_progress", Category: "business", Acceptance: "仅重试失败行", AssigneeActorID: 1, Assignee: "QA"}
	save := func() (int64, error) {
		return f.d.SaveKickoff(ctx, 1, f.d.Spaces.Key(1), "31fcf2e4-1982-4eb6-888d-3ef21dd06112", strings.Repeat("a", 64), input)
	}
	if _, err := save(); err == nil {
		t.Fatal("missing member")
	}
	_, err := f.d.Spaces.Current().ReadPlanning(ctx, `{"actors":[{"id":1,"kind":"human","displayName":"QA","enabled":true}],"squads":[]}`)
	mustLab(t, err)
	id, e := save()
	if e != nil || id == 0 {
		t.Fatal(e)
	}
	if again, e := save(); e != nil || again != id {
		t.Fatal(again, e)
	}
	input.Title = "wrong payload"
	if _, e := save(); e == nil {
		t.Fatal("key reuse")
	}
	w, e := f.d.Spaces.Current().Workspace(ctx)
	if e != nil || len(w.Requirements) != 1 || w.Requirements[0].Title != "导入" {
		t.Fatal("not idempotent", e)
	}
}
