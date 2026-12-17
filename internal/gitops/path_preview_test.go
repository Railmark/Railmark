package gitops

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"railmark/internal/model"
)

func TestPreviewPreservesNestedNames(t *testing.T) {
	root, err := model.CanonicalDirectory(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	ctx := t.Context()
	if _, err := Run(ctx, root, "init", "--template=", "-b", "main"); err != nil {
		t.Fatal(err)
	}
	repo := model.Directory{Path: root}
	for _, name := range []string{"目录/ 原始 [1] #%.txt", "目录/原始 [1] #%.txt", "目录/!+($).txt"} {
		local := filepath.Join(root, name)
		if err = os.MkdirAll(filepath.Dir(local), 0700); err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(local, []byte("body "+name), 0600); err != nil {
			t.Fatal(err)
		}
	}
	rows, err := ReadWorktreeFiles(ctx, repo)
	if err != nil || len(rows) != 3 {
		t.Fatal(rows, err)
	}
	for _, row := range rows {
		diff, err := ReadWorktreeFilePatch(ctx, repo, row.Path, true, false)
		if err != nil || !strings.Contains(diff.Patch, "+body "+row.Path) {
			t.Error(row.Path, err, diff)
		}
	}
	for _, p := range []string{"目录/../目录/!+($).txt", "./目录/!+($).txt", "目录//!+($).txt", ".git/config", "目录/不存在"} {
		if _, err := ReadWorktreeFilePatch(ctx, repo, p, true, false); err == nil {
			t.Error("accepted", p)
		}
	}
	if _, err := ReadWorktreeFilePatch(ctx, repo, "missing", false, true); err == nil {
		t.Error("empty diff did not report stale selection")
	}
	target := "目录/!+($).txt"
	if err := os.Symlink(filepath.Join(root, target), filepath.Join(root, "link")); err != nil {
		t.Fatal(err)
	}
	if _, err := ReadWorktreeFilePatch(ctx, repo, "link", true, false); err == nil {
		t.Fatal("followed an alias")
	}
}
