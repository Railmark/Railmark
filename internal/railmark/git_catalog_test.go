package railmark

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestGitCatalogWorktrees(t *testing.T) {
	ctx := t.Context()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	work := filepath.Join(root, "first")
	second := filepath.Join(root, "second")
	remote := filepath.Join(root, "origin.git")
	linked := filepath.Join(root, "linked")
	run := func(args ...string) {
		t.Helper()
		if out, err := exec.Command("git", args...).CombinedOutput(); err != nil {
			t.Fatal(err, string(out))
		}
	}
	run("init", "--bare", "-b", "main", remote)
	run("init", "-b", "main", work)
	run("-C", work, "-c", "user.name=QA", "-c", "user.email=qa@example.org", "commit", "--allow-empty", "-m", "init")
	run("-C", work, "remote", "add", "origin", remote)
	run("-C", work, "push", "origin", "main")
	run("clone", remote, second)
	run("-C", work, "worktree", "add", "-b", "feature", linked)
	s, err := Open(filepath.Join(root, "git.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	for _, p := range []string{work, second, linked} {
		if _, err = s.ImportProject(ctx, p, 0, "Cloud"); err != nil {
			t.Fatal(err)
		}
	}
	catalog := func() []Repository {
		rows, err := s.Repositories(ctx)
		if err != nil || len(rows) != 3 {
			t.Fatal(err, rows)
		}
		return rows
	}
	rows := catalog()
	if rows[0].Identity == rows[1].Identity || rows[0].Identity == rows[2].Identity || rows[2].Branch != "feature" || rows[0].Identity == "" {
		t.Fatal(rows)
	}
	if err = os.Rename(second, second+"-moved"); err != nil {
		t.Fatal(err)
	}
	if catalog()[1].Identity != "" {
		t.Fatal("missing checkout accepted")
	}
	if err = s.RemoveDirectory(ctx, rows[1].Directory.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = s.ImportProject(ctx, second+"-moved", 0, "Cloud"); err != nil {
		t.Fatal(err)
	}
	run("-C", work, "remote", "set-url", "origin", "https://me:secret@host.example:8443/Org/Repo?token=secret")
	now := catalog()
	if now[2].Identity == rows[1].Identity || now[2].Directory.Path != second+"-moved" {
		t.Fatalf("reimport mismatch %q vs %q sameIdentity=%v", now[2].Directory.Path, second+"-moved", now[2].Identity == rows[1].Identity)
	}
	// Re-importing the same path can recycle the last SQLite rowid.
	removed := now[2]
	if err = s.RemoveDirectory(ctx, removed.Directory.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = s.ImportProject(ctx, removed.Directory.Path, 0, "Cloud"); err != nil {
		t.Fatal(err)
	}
	if catalog()[2].Identity == removed.Identity {
		t.Fatal("same-path reimport reused identity")
	}
	if now[0].Identity == rows[0].Identity || strings.Contains(now[0].Directory.Remote, "secret") || !strings.Contains(now[0].Directory.Remote, ":8443/Org/Repo") {
		t.Fatal("remote change or redaction failed")
	}
}
