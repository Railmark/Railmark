package gitops

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"railmark/internal/model"
)

func TestPullRechecksScopeAfterFetch(t *testing.T) {
	ctx := t.Context()
	root := t.TempDir()
	run := func(dir string, args ...string) string {
		t.Helper()
		data, err := exec.Command("git", append([]string{"-C", dir}, args...)...).CombinedOutput()
		if err != nil {
			t.Fatal(err, string(data))
		}
		return strings.TrimSpace(string(data))
	}
	run(root, "init", "--bare", "-b", "main", "origin.git")
	run(root, "clone", "origin.git", "source")
	source := filepath.Join(root, "source")
	save := func(body string) {
		if err := os.WriteFile(filepath.Join(source, "file"), []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
		run(source, "add", "file")
		run(source, "-c", "user.name=Team", "-c", "user.email=qa@example.org", "commit", "-m", body)
		run(source, "push", "origin", "main")
	}
	save("initial")
	run(root, "clone", "origin.git", "work")
	work, err := filepath.EvalSymlinks(filepath.Join(root, "work"))
	if err != nil {
		t.Fatal(err)
	}
	before := run(work, "rev-parse", "HEAD")
	save("changed")
	revoked := errors.New("workspace changed")
	err = OperateBranchChecked(ctx, model.Directory{Path: work}, &Locker{}, "pull", "", "main", "origin/main", func() error { return revoked })
	if !errors.Is(err, revoked) || run(work, "rev-parse", "HEAD") != before || run(work, "rev-parse", "origin/main") == before {
		t.Fatal("expected fetch only", err)
	}
}
