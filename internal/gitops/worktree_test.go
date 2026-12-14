package gitops

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"railmark/internal/model"
)

func TestReadWorktreeFilesAndPatches(t *testing.T) {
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
	if err := os.WriteFile(filepath.Join(work, "app.txt"), []byte("line1\nline2\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	runGit("add", "app.txt")
	runGit("commit", "-m", "init")

	// Staged + unstaged change on app.txt, untracked text note.md, untracked binary blob.bin.
	if err := os.WriteFile(filepath.Join(work, "app.txt"), []byte("line1\nstaged\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	runGit("add", "app.txt")
	if err := os.WriteFile(filepath.Join(work, "app.txt"), []byte("line1\nstaged\nunstaged\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(work, "note.md"), []byte("hello\nworld\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(work, "blob.bin"), []byte{0x00, 0x01, 0x02}, 0o600); err != nil {
		t.Fatal(err)
	}

	canonical, err := model.CanonicalDirectory(work)
	if err != nil {
		t.Fatal(err)
	}
	dir := model.Directory{ID: 1, Path: canonical}
	files, err := ReadWorktreeFiles(ctx, dir)
	if err != nil || len(files) != 3 {
		t.Fatalf("unexpected worktree files: %+v (%v)", files, err)
	}

	unstaged, err := ReadWorktreeFilePatch(ctx, dir, "app.txt", false, false)
	if err != nil || !strings.Contains(unstaged.Patch, "+unstaged") {
		t.Fatalf("expected unstaged patch, got %+v (%v)", unstaged, err)
	}
	staged, err := ReadWorktreeFilePatch(ctx, dir, "app.txt", false, true)
	if err != nil || !strings.Contains(staged.Patch, "+staged") || strings.Contains(staged.Patch, "+unstaged") {
		t.Fatalf("expected staged patch, got %+v (%v)", staged, err)
	}
	untracked, err := ReadWorktreeFilePatch(ctx, dir, "note.md", true, false)
	if err != nil || !strings.Contains(untracked.Patch, "+++ b/note.md") || !strings.Contains(untracked.Patch, "+hello") {
		t.Fatalf("expected synthetic diff for untracked text, got %+v (%v)", untracked, err)
	}
	binary, err := ReadWorktreeFilePatch(ctx, dir, "blob.bin", true, false)
	if err != nil || binary.Issue == "" {
		t.Fatalf("expected binary notice, got %+v (%v)", binary, err)
	}
	if _, err := ReadWorktreeFilePatch(ctx, dir, "../secret", true, false); err == nil {
		t.Fatal("expected path traversal rejection")
	}
}
