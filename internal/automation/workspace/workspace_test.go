package workspace

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCheckoutUsesBoundBranchAndKeepsOriginalWork(t *testing.T) {
	ctx := context.Background()
	canonical, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	project := filepath.Join(canonical, "项目 A")
	if err := os.Mkdir(project, 0700); err != nil {
		t.Fatal(err)
	}
	git := func(dir string, args ...string) string {
		t.Helper()
		out, err := repositoryGit(ctx, dir, args...)
		if err != nil {
			t.Fatalf("git %v: %v", args, err)
		}
		return strings.TrimSpace(out)
	}
	write := func(dir, content string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, "feature.txt"), []byte(content), 0644); err != nil {
			t.Fatal(err)
		}
	}
	git(project, "init", "--initial-branch=main")
	write(project, "main")
	git(project, "add", "feature.txt")
	git(project, "-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-m", "seed")
	git(project, "checkout", "-b", "feature/version-a")
	write(project, "feature/version-a")
	git(project, "add", "feature.txt")
	git(project, "-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-m", "feature")
	wantCommit := git(project, "rev-parse", "HEAD")
	git(project, "checkout", "main")
	write(project, "uncommitted local work")

	handle, commit, err := checkout(ctx, filepath.Join(canonical, "automation"), Task{Directory: project, Branch: "feature/version-a"})
	if err != nil {
		t.Fatal(err)
	}
	defer handle.close(false)
	copy := handle.root.Name()
	body, err := os.ReadFile(filepath.Join(copy, "feature.txt"))
	if err != nil || string(body) != "feature/version-a" || commit != wantCommit || git(copy, "remote") != "" {
		t.Fatalf("bad checkout: %s, %s, %v", body, commit, err)
	}
	write(copy, "agent change")
	body, err = os.ReadFile(filepath.Join(project, "feature.txt"))
	if err != nil || string(body) != "uncommitted local work" || git(project, "branch", "--show-current") != "main" {
		t.Fatalf("original worktree changed: %s, %v", body, err)
	}
}

func TestFileToolsStayWithinCheckout(t *testing.T) {
	base, outside := t.TempDir(), t.TempDir()
	if err := os.Symlink(outside, filepath.Join(base, "link")); err != nil {
		t.Fatal(err)
	}
	root, err := os.OpenRoot(base)
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()
	for _, name := range []string{"link/new.txt", "../outside.txt", ".GIT/config", ".env.local"} {
		if err := editSource(root, name, "", "unsafe"); err == nil {
			t.Errorf("accepted unsafe or non-source path: %s", name)
		}
	}
	if err := editSource(root, "src/index.txt", "", "current"); err != nil {
		t.Fatal(err)
	}
	if err := editSource(root, "src/index.txt", "current", "updated"); err != nil {
		t.Fatal(err)
	}
	if got, err := inspectFiles(root, "src", "updated"); err != nil || !strings.Contains(got, "src/index.txt:1: updated") {
		t.Fatalf("search result %q, %v", got, err)
	}
}
