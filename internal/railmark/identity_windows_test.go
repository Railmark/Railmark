package railmark

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestWindowsReplacedCheckoutAndJunction(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "项目 A")
	alias := filepath.Join(root, "别名")
	initRepo := func() {
		if out, err := exec.Command("git", "init", "-b", "main", dir).CombinedOutput(); err != nil {
			t.Fatal(err, string(out))
		}
	}
	initRepo()
	t.Setenv("RM_ALIAS", alias)
	t.Setenv("RM_TARGET", dir)
	if out, err := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
		"New-Item -ItemType Junction -Path $env:RM_ALIAS -Target $env:RM_TARGET -ErrorAction Stop").CombinedOutput(); err != nil {
		t.Fatal(err, string(out))
	}
	db, err := Open(filepath.Join(root, "db.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	ctx := t.Context()
	d, err := db.ImportProject(ctx, filepath.ToSlash(dir), 0, "测试")
	if err != nil {
		t.Fatal(err)
	}
	same, err := db.ImportProject(ctx, alias, 0, "测试")
	if err != nil || d.ID != same.ID {
		t.Fatal(d, same, err)
	}
	repo := func() string {
		r, err := db.Repository(ctx, d.ID, d.Path)
		if err != nil || r.Identity == "" {
			t.Fatal(err, r.Issue)
		}
		return r.Identity
	}
	before := repo()
	if err := os.Rename(dir, dir+" old"); err != nil {
		t.Fatal(err)
	}
	initRepo()

	if repo() == before {
		t.Fatal("replacement kept identity")
	}
}
