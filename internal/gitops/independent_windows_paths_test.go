package gitops

import (
	"os"
	"path/filepath"
	"railmark/internal/model"
	"strings"
	"testing"
)

func TestIndependentSpaceInFileName(t *testing.T) {
	ctx := t.Context()
	root, err := model.CanonicalDirectory(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	d := model.Directory{Path: root}
	run := func(args ...string) string {
		out, err := Run(ctx, root, args...)
		if err != nil {
			t.Fatal(err)
		}
		return Line(out)
	}
	run("init", "--template=", "-b", "main")
	write := func(path string, body string) {
		if err := os.WriteFile(filepath.Join(root, path), []byte(body+"\n"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	normal, spaced := "付款 [1].txt", " 付款 [1].txt"
	for _, phase := range []string{"untracked", "unstaged", "staged"} {
		write(spaced, "selected-file-"+phase)
		write(normal, "different-file-"+phase)
		if phase == "staged" {
			run("add", "-A")
		}
		rows, err := ReadWorktreeFiles(ctx, d)
		if err != nil {
			t.Fatal(err)
		}
		t.Logf("%s rows %#v", phase, rows)
		found := false
		for _, r := range rows {
			if r.Path != spaced {
				continue
			}
			found = true
			patch, err := ReadWorktreeFilePatch(ctx, d, r.Path, r.Untracked, phase == "staged")
			if err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(patch.Patch, "+selected-file-"+phase) || strings.Contains(patch.Patch, "+different-file-") {
				t.Errorf("%s selected %q but got %s", phase, r.Path, patch.Patch)
			}
		}
		if !found {
			t.Fatal("Git did not list the selected file")
		}
		if phase == "untracked" {
			run("add", "-A")
			run("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgSign=false", "commit", "-m", "base")
		}
	}
}
