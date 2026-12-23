package workspace

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestDeliveryStoreCreationSealAndRecovery(t *testing.T) {
	data, repo, outside := t.TempDir(), t.TempDir(), t.TempDir()
	repo, err := filepath.EvalSymlinks(repo)
	if err != nil {
		t.Fatal(err)
	}
	location := filepath.Join(data, "automation")
	ctx := t.Context()
	git := func(args ...string) {
		t.Helper()
		if _, err := repositoryGit(ctx, repo, args...); err != nil {
			t.Fatal(err)
		}
	}
	git("init", "--initial-branch=main")
	git("-c", "user.name=test", "-c", "user.email=t@example.org", "commit", "--allow-empty", "-m", "seed")
	task := Task{Directory: repo, Branch: "main"}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	must(os.Symlink(outside, location))
	if _, _, err := checkout(ctx, location, task); err == nil {
		t.Fatal("created copy in redirected root")
	}
	must(os.Remove(location))
	copy, base, err := checkout(ctx, location, task)
	must(err)
	defer copy.close(true)
	must(copy.root.WriteFile("a.go", []byte("package safe\n"), 0600))
	w := WorkOrder{Target: "bound"}
	r := RunResult{Directory: copy.root.Name(), BaseCommit: base, Changes: []Change{{Path: "a.go", Status: "??"}}}
	receipts := filepath.Join(data, "workflow-receipts")
	must(os.Symlink(outside, receipts))
	if err = w.seal(ctx, location, copy, &r); err == nil {
		t.Fatal("saved receipt in redirected root")
	}
	entries, e := os.ReadDir(outside)
	must(e)
	if len(entries) != 0 {
		t.Fatal("unexpected write outside desktop data")
	}
	must(os.Remove(receipts))
	must(w.seal(ctx, location, copy, &r))
	w.Previous = r.Artifact
	if _, _, err = w.load(ctx, location, base); err != nil {
		t.Fatal(err)
	}
	if _, _, err = w.load(ctx, location, "changed"); err == nil || !strings.HasPrefix(err.Error(), "[ARTIFACT_TARGET_CHANGED]") {
		t.Fatal("base change not classified", err)
	}
	must(copy.root.WriteFile("a.go", []byte("package modified\n"), 0600))
	if _, _, err = w.load(ctx, location, base); err == nil || !strings.HasPrefix(err.Error(), "[ARTIFACT_INVALID]") {
		t.Fatal("corrupt copy not classified", err)
	}
	fresh, _, err := checkout(ctx, location, task)
	must(err)
	defer fresh.close(false)
	if _, err = fresh.root.Lstat("a.go"); !os.IsNotExist(err) {
		t.Fatal("uncommitted change was transferred")
	}
	if old, err := copy.root.ReadFile("a.go"); err != nil || string(old) != "package modified\n" {
		t.Fatal("old copy overwritten")
	}
}
