package git

import (
	"testing"

	"railmark/internal/railmark"
)

func TestR5Comparison(t *testing.T) {
	f := newLab(t, true)
	f.git("switch", "-c", "feature/a")
	source := "feature/a"
	check := func(target string, allow bool) {
		t.Helper()
		v := DeliveryContext{RequirementID: f.issue(source, target), Group: "frontend", Branch: source, Target: target}
		before := f.refs()
		proof, err := f.g.Comparison(t.Context(), "local", f.dir.ProjectID, f.dir.ID, f.dir.Path, v)
		t.Logf("target=%q head=%s bare=%q proof=%+v err=%v", target, f.git("rev-parse", "HEAD"), before, proof.Refs, err)
		if allow != (err == nil) || before != f.refs() {
			t.Fatal("incorrect eligibility or side effect")
		}
		if allow && (proof.Head != f.git("rev-parse", "HEAD") || proof.Head != f.git("--git-dir="+f.bare, "rev-parse", "refs/heads/"+proof.Target) || proof.Source != source) {
			t.Fatal("wrong proof")
		}
	}
	check("review/a", false)
	f.git("push", "origin", "feature/a:refs/heads/review/a", "feature/a:refs/heads/feature/a")
	check("", true)
	check("review/a", true)
	check("refs/remotes/origin/review/a", true)
	check("origin/review/a", false)
	f.git("switch", "main")
	check("review/a", false)
	f.git("switch", "-c", "other")
	f.git("commit", "--allow-empty", "-m", "different delivery")
	f.git("push", "origin", "other:refs/heads/review/a")
	f.git("switch", "feature/a")
	check("review/a", false)
	f.git("commit", "--allow-empty", "-m", "local only")
	check("", false)
	check("review/a", false)
	f.git("push", "origin", "feature/a")
	check("", true)
	f.git("remote", "set-url", "origin", f.bare+"-other")
	check("", false)
	f.git("remote", "set-url", "origin", f.bare)
	f.git("config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/wrong/*")
	check("", false)
}

func TestRound3ComparisonBase(t *testing.T) {
	f := newLab(t, true)
	f.git("switch", "-c", "feature/a")
	f.git("push", "origin", "feature/a:refs/heads/review/a")
	id := f.issue("feature/a", "review/a")
	current := func() string {
		evidence, e := f.g.Comparison(t.Context(), "local", f.dir.ProjectID, f.dir.ID, f.dir.Path, DeliveryContext{RequirementID: id, Group: "frontend", Branch: "feature/a", Target: "review/a"})
		mustLab(t, e)
		t.Logf("base=%s head=%s", evidence.Base, evidence.Head)
		return evidence.Base
	}
	if current() != "main" {
		t.Fatal("wrong base")
	}
	_, _, _, revision, e := f.d.Spaces.Current().DeliveryBinding(t.Context(), id, f.dir.ProjectID, f.dir.ID, "frontend")
	mustLab(t, e)
	_, e = f.d.Spaces.Current().SaveRequirement(t.Context(), railmark.SaveRequirementInput{ID: id, Revision: revision, Title: "交付", State: "in_progress", Projects: []railmark.ProjectLink{{DirectoryID: f.dir.ID, Group: "frontend", State: "in_progress", Branch: "feature/a", BaseBranch: "release/v2", PushTarget: "review/a"}}})
	mustLab(t, e)
	if current() != "release/v2" {
		t.Fatal("stale base")
	}
}
