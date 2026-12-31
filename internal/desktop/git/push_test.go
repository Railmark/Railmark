package git

import (
	"strings"
	"testing"

	"railmark/internal/gitops"
)

func (f *gitLab) delivery(id int64, branch, target string) GitReview {
	f.t.Helper()
	v, err := f.g.ReviewDeliveryGit(f.t.Context(), "local", f.dir.ProjectID, f.dir.ID, f.dir.Path, "main", DeliveryContext{RequirementID: id, Group: "frontend", Branch: branch, Target: target})
	if err != nil {
		f.t.Fatal(err)
	}
	return v
}
func (f *gitLab) pushPreview(v GitReview, choice string) PushPreview {
	f.t.Helper()
	p, err := f.g.PreparePush(f.t.Context(), v.Token, choice)
	if err != nil {
		f.t.Fatal(err)
	}
	return p
}
func (f *gitLab) confirm(p PushPreview) error {
	_, err := f.g.ApplyGit(f.t.Context(), p.Token, GitChange{Kind: "push", Name: p.Source, Ref: p.Target})
	return err
}
func TestG1IntentAndRef(t *testing.T) {
	f := newLab(t, true)
	ctx := t.Context()
	f.git("switch", "-c", "feature/退款")
	head := f.git("rev-parse", "HEAD")
	for _, branch := range []string{"", "main"} {
		id := f.issue(branch, "feature/退款")
		if _, err := f.g.PreparePush(ctx, f.delivery(id, branch, "feature/退款").Token, ""); err == nil {
			t.Fatal("unbound/mismatched push")
		}
	}
	id := f.issue("feature/退款", "origin/审核/a")
	v := f.delivery(id, "feature/退款", "origin/审核/a")
	if _, err := f.g.PreparePush(ctx, v.Token, ""); err == nil {
		t.Fatal("ambiguous historical target accepted")
	}
	p := f.pushPreview(v, "tracking")
	if p.Head != head || p.Target != "审核/a" || p.Source != "feature/退款" || p.Remote != "origin" {
		t.Fatal(p)
	}
	altered := p
	altered.Target = "other"
	if f.confirm(altered) == nil || f.refs() != "" {
		t.Fatal("substituted destination")
	}
	p = f.pushPreview(v, "tracking")
	if err := f.confirm(p); err != nil {
		t.Fatal(err)
	}
	if f.confirm(p) == nil {
		t.Fatal("replay")
	}
	if f.refs() != head+" refs/heads/审核/a" {
		t.Fatal(f.refs())
	}
	if f.git("for-each-ref", "--format=%(upstream)", "refs/heads/feature/退款") != "" {
		t.Fatal("modified upstream")
	}
	t.Logf("source=%s commit=%s bare=%s", p.Source, p.Head, f.refs())
	literal := f.pushPreview(f.delivery(id, "feature/退款", "origin/审核/a"), "literal")
	if literal.Target != "origin/审核/a" {
		t.Fatal(literal)
	}
	if err := f.confirm(literal); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(f.refs(), head+" refs/heads/origin/审核/a") {
		t.Fatal(f.refs())
	}
	before := f.refs()
	p = f.pushPreview(f.delivery(id, "feature/退款", "origin/审核/a"), "tracking")
	if _, err := f.d.Spaces.Current().UpdateDeliveryField(ctx, id, f.dir.ID, "frontend", "branch", "main", 1); err != nil {
		t.Fatal(err)
	}
	if f.confirm(p) == nil || f.refs() != before {
		t.Fatal("stale delivery")
	}
	p = f.pushPreview(f.review(), "")
	f.git("commit", "--allow-empty", "-m", "changed")
	if f.confirm(p) == nil || f.refs() != before {
		t.Fatal("changed commit")
	}
	p = f.pushPreview(f.review(), "")
	if err := f.confirm(p); err != nil || !strings.Contains(f.refs(), f.git("rev-parse", "HEAD")+" refs/heads/feature/退款") {
		t.Fatal(err, f.refs())
	}
	f.git("switch", "--detach")
	if _, err := f.g.PreparePush(ctx, f.review().Token, ""); err == nil {
		t.Fatal("detached")
	}
}
func TestG1Targets(t *testing.T) {
	f := newLab(t, true)
	for input, want := range map[string]string{"": "main", "feature/测试": "feature/测试", "refs/heads/origin/a": "origin/a", "refs/remotes/origin/a": "a"} {
		got, e := gitops.PushDestination(t.Context(), f.dir.Path, "main", input, "")
		if e != nil || got != want {
			t.Fatal(input, got, e)
		}
	}
	f.git("remote", "add", "upstream", f.bare)
	for _, input := range []string{"refs/remotes/fork/a", "upstream/main", "refs/tags/a", "origin/a", "*", ":a", "a:b", "+force", "-x", "a..b", "HEAD", "refs/heads/"} {
		if _, e := gitops.PushDestination(t.Context(), f.dir.Path, "main", input, ""); e == nil {
			t.Fatal(input)
		}
	}
}

func TestG1TicketScopeAndCloud(t *testing.T) {
	f := newLab(t, true)
	ctx := t.Context()
	project := f.pushPreview(f.review(), "")
	if err := f.g.ConfigureGit("other", 1, false, nil); err != nil {
		t.Fatal(err)
	}
	if f.confirm(project) == nil || f.refs() != "" {
		t.Fatal("scope changed")
	}
	rows, err := f.g.LocalRepositories(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if err = f.g.ConfigureGit("cloud", 1, true, []GitBinding{{ProjectID: f.dir.ProjectID, DirectoryID: f.dir.ID, Identity: rows[0].Identity}}); err != nil {
		t.Fatal(err)
	}
	id := f.issue("main", "")
	review := func() GitReview {
		v, e := f.g.ReviewDeliveryGit(ctx, "cloud", f.dir.ProjectID, f.dir.ID, f.dir.Path, "main", DeliveryContext{RequirementID: id, Group: "frontend", Branch: "main"})
		if e != nil {
			t.Fatal(e)
		}
		return v
	}
	if _, err = f.g.PreparePush(ctx, review().Token, ""); err == nil {
		t.Fatal("cloud used same-number local delivery")
	}
	f.write("draft", "pending")
	if err = f.g.StagePaths(ctx, review().Token, []string{"draft"}, false); err == nil {
		t.Fatal("unverified cloud staging")
	}
	f.git("add", "draft")
	if _, err = f.g.PrepareCommit(ctx, review().Token); err == nil {
		t.Fatal("unverified cloud commit")
	}
	if f.refs() != "" {
		t.Fatal("remote changed")
	}
}
