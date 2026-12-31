package git

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"railmark/internal/railmark"
)

// The TS integration test reads only this sanitized payload. No path, credentials,
// raw command output, Git configuration or user identity is exported.
func TestGitDeliveryRoundTrip(t *testing.T) {
	ctx := t.Context()
	f := newLab(t, true)
	f.git("push", "origin", "main")
	initial := f.git("rev-parse", "HEAD")
	branch := "feature/退款"
	target := "refs/remotes/origin/review/退款"
	f.git("switch", "-c", branch)
	version, err := f.d.Spaces.Current().SaveVersion(ctx, railmark.Version{Name: "验收", State: "open"})
	if err != nil {
		t.Fatal(err)
	}
	id, err := f.d.Spaces.Current().SaveRequirement(ctx, railmark.SaveRequirementInput{
		Title: "核对退款", VersionID: version, State: "done",
		Projects: []railmark.ProjectLink{{DirectoryID: f.dir.ID, Group: "frontend", State: "done", Branch: branch, BaseBranch: "main", PushTarget: target}},
	})
	if err != nil {
		t.Fatal(err)
	}
	f.write("review me.txt", "confirmed\n")
	f.write("later.txt", "later\n")
	f.write("ide.txt", "IDE\n")
	f.git("add", "ide.txt")
	review := func() GitReview { return f.delivery(id, branch, target) }
	if err = f.g.StagePaths(ctx, review().Token, []string{"review me.txt"}, false); err != nil {
		t.Fatal(err)
	}
	patch, err := f.g.WorktreeFilePatch(ctx, f.dir.ID, "review me.txt", false, true)
	if err != nil || !strings.Contains(patch.Patch, "+confirmed") {
		t.Fatal("missing staged patch")
	}
	p, err := f.g.PrepareCommit(ctx, review().Token)
	if err != nil || !slices.Equal(p.Files, []string{"ide.txt", "review me.txt"}) {
		t.Fatal(err, p.Files)
	}
	before := f.refs()
	oid := f.commit(p, "复核退款流程")
	if f.git("rev-parse", "HEAD") != oid || f.refs() != before || f.git("status", "--porcelain") != "?? later.txt" {
		t.Fatal("unexpected effect of commit")
	}
	// Existing push protection rejects the remaining untracked file.
	plan := f.pushPreview(review(), "")
	if f.confirm(plan) == nil || f.refs() != before {
		t.Fatal("dirty push")
	}
	// Explicitly store and later restore the remaining work through the normal Stash actions.
	if _, err = f.g.ApplyGit(ctx, review().Token, GitChange{Kind: "stash"}); err != nil {
		t.Fatal(err)
	}
	plan = f.pushPreview(review(), "")
	if f.refs() != before {
		t.Fatal("preview wrote to remote")
	}
	if err = f.confirm(plan); err != nil {
		t.Fatal(err)
	}
	dest := "refs/heads/review/退款"
	actual := f.git("--git-dir="+f.bare, "rev-parse", dest)
	if actual != oid || f.refs() != initial+" refs/heads/main\n"+oid+" "+dest {
		t.Fatal("wrong references")
	}
	if _, err = f.g.ApplyGit(ctx, review().Token, GitChange{Kind: "pop", Ref: "stash@{0}"}); err != nil {
		t.Fatal(err)
	}
	if f.git("status", "--porcelain") != "?? later.txt" {
		t.Fatal("lost unselected work")
	}
	s, err := f.g.InspectGit(ctx, "local", f.dir.ProjectID, f.dir.ID, f.dir.Path)
	if err != nil {
		t.Fatal(err)
	}
	d, err := f.g.CheckDelivery(ctx, "local", f.dir.ProjectID, f.dir.ID, f.dir.Path, branch, "main")
	if err != nil || d.UnmergedCount != 1 || d.UnmergedBase != "origin/main" {
		t.Fatal(err, d)
	}
	payload, err := json.Marshal(map[string]any{"source": branch, "target": dest, "commit": oid, "actual": actual, "files": p.Files, "remaining": "later.txt", "snapshot": s, "delivery": d})
	if err != nil {
		t.Fatal(err)
	}
	t.Log("GIT_FLOW", string(payload))
}
