package git

import (
	"path/filepath"
	"testing"
)

func TestR4Identities(t *testing.T) {
	for _, which := range []string{"user", "author", "committer", "both", "linked", "missing", "changed"} {
		t.Run(which, func(t *testing.T) {
			f := newLab(t, true)
			if which == "linked" {
				extra := filepath.Join(t.TempDir(), "linked")
				f.git("worktree", "add", "-b", "linked", extra)
				var err error
				f.dir, err = f.d.Spaces.Current().ImportProject(t.Context(), extra, 0, "linked")
				mustLab(t, err)
				f.git("config", "extensions.worktreeConfig", "true")
				f.git("config", "--worktree", "user.name", "Linked")
			}
			if which == "author" || which == "both" {
				f.git("config", "author.name", "Other Author")
				f.git("config", "author.email", "other@example.invalid")
			}
			if which == "committer" || which == "both" {
				f.git("config", "committer.name", "Release")
				f.git("config", "committer.email", "release@example.invalid")
			}
			f.write("draft", "one")
			f.git("add", "draft")
			if which == "missing" {
				f.git("config", "--unset", "user.name")
				check := f.unchanged("draft")
				_, err := f.g.PrepareCommit(t.Context(), f.review().Token)
				check(err)
				return
			}
			plan := f.plan()
			if which == "changed" {
				f.git("config", "committer.email", "changed@example.invalid")
				check := f.unchanged("draft")
				_, err := f.g.ApplyGit(t.Context(), plan.Token, GitChange{Kind: "commit", Name: "changed"})
				check(err)
				return
			}
			oid := f.commit(plan, "confirm")
			actual := f.git("show", "-s", "--format=%an <%ae>%n%cn <%ce>", oid)
			expected := plan.Author + "\n" + plan.Committer
			t.Logf("oid=%s preview=%q actual=%q", oid, expected, actual)
			if actual != expected {
				t.Fatal("identity mismatch")
			}
		})
	}
}
