package railmark

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestStashPushListAndPop(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("Git is required")
	}
	ctx := t.Context()
	work := t.TempDir()
	runGit := func(args ...string) {
		t.Helper()
		common := []string{"-C", work, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Railmark Test",
			"-c", "user.email=railmark@example.invalid", "-c", "commit.gpgSign=false"}
		if out, err := exec.CommandContext(ctx, "git", append(common, args...)...).CombinedOutput(); err != nil {
			t.Fatalf("git %v: %s (%v)", args, out, err)
		}
	}
	runGit("init", "--template=", "--initial-branch=main")
	runGit("config", "--local", "core.hooksPath", os.DevNull)
	if err := os.WriteFile(filepath.Join(work, "tracked.txt"), []byte("v1\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	runGit("add", "tracked.txt")
	runGit("commit", "-m", "init")

	store, err := Open(filepath.Join(t.TempDir(), "railmark.sqlite3"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	dir, err := store.ImportProject(ctx, work, 0, "demo")
	if err != nil {
		t.Fatal(err)
	}

	if err := store.StashPush(ctx, dir.ID, "", true); err == nil {
		t.Fatal("expected StashPush on clean worktree to fail")
	}

	if err := os.WriteFile(filepath.Join(work, "tracked.txt"), []byte("v2\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(work, "extra.txt"), []byte("untracked\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := store.StashPush(ctx, dir.ID, "wip demo", true); err != nil {
		t.Fatalf("StashPush failed: %v", err)
	}

	snap := InspectGit(ctx, dir, "", true)
	if snap.Staged != 0 || snap.Unstaged != 0 || snap.Untracked != 0 || snap.StashCount != 1 {
		t.Fatalf("expected clean worktree with 1 stash, got %+v", snap)
	}
	entries, err := store.ListStashes(ctx, dir.ID)
	if err != nil || len(entries) != 1 || entries[0].Ref != "stash@{0}" {
		t.Fatalf("unexpected stash list: %+v (%v)", entries, err)
	}
	if err := store.StashPop(ctx, dir.ID, "badref"); err == nil {
		t.Fatal("expected invalid stash ref to be rejected")
	}
	if err := store.StashPop(ctx, dir.ID, "stash@{0}"); err != nil {
		t.Fatalf("StashPop failed: %v", err)
	}
	after := InspectGit(ctx, dir, "", true)
	if after.Unstaged != 1 || after.Untracked != 1 || after.StashCount != 0 {
		t.Fatalf("expected changes restored and stash cleared, got %+v", after)
	}
}
