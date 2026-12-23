package railmark

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"railmark/lib/i18n"
)

func TestGitExtraOperationsAndSummary(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("Git is required")
	}
	ctx := t.Context()
	remote, local := t.TempDir(), t.TempDir()
	run := func(path string, args ...string) string {
		t.Helper()
		opts := []string{"-c", "core.hooksPath=/dev/null", "-c", "user.name=Railmark",
			"-c", "user.email=test@example.invalid", "-c", "commit.gpgSign=false"}
		out, err := git(ctx, path, append(opts, args...)...)
		if err != nil {
			t.Fatalf("git %v: %v", args, err)
		}
		return gitLine(out)
	}
	commitFile := func(path, name, body, msg string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(path, name), []byte(body+"\n"), 0600); err != nil {
			t.Fatal(err)
		}
		run(path, "add", "--", name)
		run(path, "commit", "-m", msg)
	}

	run(remote, "init", "--bare", "--template=", "--initial-branch=main")
	run(local, "init", "--template=", "--initial-branch=main")
	run(local, "config", "--local", "core.hooksPath", os.DevNull)
	commitFile(local, "app.txt", "v1", "init app")
	run(local, "remote", "add", "origin", remote)
	run(local, "push", "-u", "origin", "main")

	store, err := Open(filepath.Join(t.TempDir(), "railmark.sqlite3"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	verID, err := store.SaveVersion(ctx, Version{Name: "3.0.0", State: "open"})
	if err != nil {
		t.Fatal(err)
	}
	dir, err := store.ImportProject(ctx, local, 0, "RailmarkApp")
	if err != nil {
		t.Fatal(err)
	}

	if err := store.CreateAndCheckoutBranch(ctx, dir.ID, "feat/login", "main"); err != nil {
		t.Fatalf("create and checkout branch: %v", err)
	}
	if got := run(local, "branch", "--show-current"); got != "feat/login" {
		t.Fatalf("current branch = %q, want feat/login", got)
	}
	commitFile(local, "login.txt", "login logic", "feat: add login")

	if err := store.PushGitBranch(ctx, dir.ID, "feat/login", ""); err != nil {
		t.Fatalf("push branch: %v", err)
	}
	if got := run(remote, "rev-parse", "refs/heads/feat/login"); got != run(local, "rev-parse", "HEAD") {
		t.Fatal("remote branch did not receive pushed commit")
	}

	cleanCheck, err := store.CheckMergeConflict(ctx, dir.ID, "feat/login", "main")
	if err != nil {
		t.Fatal(err)
	}
	if cleanCheck.Issue == "" && !cleanCheck.Clean {
		t.Fatalf("expected clean merge check, got %+v", cleanCheck)
	}

	commitFile(local, "app.txt", "v2-feat", "feat: edit app")
	run(local, "switch", "main")
	commitFile(local, "app.txt", "v2-main", "main: edit app")
	run(local, "push", "origin", "main")
	run(local, "switch", "feat/login")

	conflictCheck, err := store.CheckMergeConflict(ctx, dir.ID, "feat/login", "main")
	if err != nil {
		t.Fatal(err)
	}
	if conflictCheck.Issue == "" {
		if conflictCheck.Clean || !slicesContains(conflictCheck.ConflictingFiles, "app.txt") {
			t.Fatalf("expected app.txt conflict, got %+v", conflictCheck)
		}
	}

	reqID, err := store.SaveRequirement(ctx, SaveRequirementInput{
		VersionID: verID,
		Title:     "登录改造",
		State:     "in_progress",
		Priority:  "high",
		Projects:  []ProjectLink{{DirectoryID: dir.ID, Group: "backend", State: "in_progress", Branch: "feat/login", BaseBranch: "main"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.QuickCreateSubIssue(ctx, reqID, "补单测", "medium", "", 0, 1); err != nil {
		t.Fatal(err)
	}
	previous := i18n.Chinese()
	t.Cleanup(func() { i18n.SetChinese(previous) })
	for _, tc := range []struct {
		chinese bool
		heading string
		status  string
	}{
		{true, "## 仓库变更", "**状态**：开发中"},
		{false, "## Repository changes", "**Status**: In progress"},
	} {
		i18n.SetChinese(tc.chinese)
		summary, err := store.BuildRequirementSummary(ctx, reqID)
		if err != nil {
			t.Fatal(err)
		}
		for _, want := range []string{tc.heading, tc.status, "RM-1 登录改造", "3.0.0", "补单测", "feat/login", "feat: add login", "app.txt"} {
			if !strings.Contains(summary.Markdown, want) {
				t.Fatalf("summary missing %q:\n%s", want, summary.Markdown)
			}
		}
	}
}

func slicesContains(items []string, target string) bool {
	for _, item := range items {
		if item == target {
			return true
		}
	}
	return false
}
