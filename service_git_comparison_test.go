package main

import "testing"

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
