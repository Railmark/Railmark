package railmark

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestBranchLifecycleAbortAndBatchFetch(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("Git is required")
	}
	ctx := t.Context()
	remote, work := t.TempDir(), t.TempDir()
	runGit := func(dir string, args ...string) {
		t.Helper()
		common := []string{"-C", dir, "-c", "core.hooksPath=/dev/null", "-c", "user.name=Railmark Test",
			"-c", "user.email=railmark@example.invalid", "-c", "commit.gpgSign=false"}
		if out, err := exec.CommandContext(ctx, "git", append(common, args...)...).CombinedOutput(); err != nil {
			t.Fatalf("git %v: %s (%v)", args, out, err)
		}
	}
	runGit(remote, "init", "--bare", "--template=", "--initial-branch=main")
	runGit(work, "init", "--template=", "--initial-branch=main")
	// OperateGitBranch invokes Git outside runGit and needs a committer even for a conflicted merge.
	runGit(work, "config", "--local", "core.hooksPath", os.DevNull)
	runGit(work, "config", "--local", "user.name", "Railmark Test")
	runGit(work, "config", "--local", "user.email", "railmark@example.invalid")
	if err := os.WriteFile(filepath.Join(work, "shared.txt"), []byte("base\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	runGit(work, "add", "shared.txt")
	runGit(work, "commit", "-m", "base")
	runGit(work, "remote", "add", "origin", remote)
	runGit(work, "push", "-u", "origin", "main")

	// Create a remote-only branch origin/topic.
	runGit(work, "switch", "-c", "topic")
	runGit(work, "commit", "--allow-empty", "-m", "topic work")
	runGit(work, "push", "origin", "topic")
	runGit(work, "switch", "main")
	runGit(work, "branch", "-D", "topic")

	// Create an unmerged branch feature/a with conflict against main.
	runGit(work, "switch", "-c", "feature/a")
	if err := os.WriteFile(filepath.Join(work, "shared.txt"), []byte("feature\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	runGit(work, "commit", "-am", "feature change")
	runGit(work, "switch", "main")
	if err := os.WriteFile(filepath.Join(work, "shared.txt"), []byte("mainline\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	runGit(work, "commit", "-am", "mainline change")

	store, err := Open(filepath.Join(t.TempDir(), "railmark.sqlite3"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	verID, err := store.SaveVersion(ctx, Version{Name: "20261210", State: "open"})
	if err != nil {
		t.Fatal(err)
	}
	dir, err := store.ImportProject(ctx, work, 0, "app")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.SaveRequirement(ctx, SaveRequirementInput{
		VersionID: verID, Title: "test", State: "in_progress",
		Projects: []ProjectLink{{DirectoryID: dir.ID, Group: "frontend", State: "in_progress", BaseBranch: "main"}},
	}); err != nil {
		t.Fatal(err)
	}

	// Safe delete rejects unmerged branch, force delete succeeds.
	if err := store.DeleteLocalBranch(ctx, dir.ID, "main", false); err == nil {
		t.Fatal("expected deleting main to be rejected")
	}
	if err := store.DeleteLocalBranch(ctx, dir.ID, "feature/a", false); err == nil {
		t.Fatal("expected non-force delete of unmerged branch to fail")
	}

	// Trigger merge conflict, detect InProgressOp, and abort cleanly.
	if err := store.OperateGitBranch(ctx, dir.ID, "merge", "refs/heads/feature/a", "main", ""); err == nil {
		t.Fatal("expected merge conflict")
	}
	if snap := InspectGit(ctx, dir, "", false); snap.InProgressOp != "merge" || snap.Conflicted == 0 {
		t.Fatalf("expected merge inProgressOp, got %+v", snap)
	}
	if err := store.AbortGitOperation(ctx, dir.ID, "merge"); err != nil {
		t.Fatalf("AbortGitOperation failed: %v", err)
	}
	if snap := InspectGit(ctx, dir, "", false); snap.InProgressOp != "" || snap.Conflicted != 0 {
		t.Fatalf("expected clean state after abort, got %+v", snap)
	}

	if err := store.DeleteLocalBranch(ctx, dir.ID, "feature/a", true); err != nil {
		t.Fatalf("force DeleteLocalBranch failed: %v", err)
	}
	if err := store.CheckoutRemoteBranch(ctx, dir.ID, "refs/remotes/origin/topic"); err != nil {
		t.Fatalf("CheckoutRemoteBranch failed: %v", err)
	}
	if snap := InspectGit(ctx, dir, "", false); snap.Branch != "topic" || snap.Upstream != "origin/topic" {
		t.Fatalf("expected checked out topic tracking origin/topic, got %+v", snap)
	}

	fetched, err := store.FetchVersionGit(ctx, verID)
	if err != nil || len(fetched) != 1 || fetched[0].Error != "" || fetched[0].FetchedAt == "" {
		t.Fatalf("FetchVersionGit unexpected result: %+v (%v)", fetched, err)
	}
}
