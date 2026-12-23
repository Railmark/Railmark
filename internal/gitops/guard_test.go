package gitops

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"railmark/internal/model"
)

func TestPullRechecksScopeAfterFetch(t *testing.T) {
	f := newPullGuardFixture(t)
	revoked := errors.New("workspace changed")
	err := OperateBranchChecked(t.Context(), f.work, &Locker{}, "pull", "", "main", "origin/main", func() error {
		if got := f.run(f.work.Path, "rev-parse", "origin/main"); got != f.target {
			t.Fatalf("scope recheck ran before fetch: origin/main = %s, want %s", got, f.target)
		}
		return revoked
	})
	if !errors.Is(err, revoked) {
		t.Fatalf("pull error = %v, want %v", err, revoked)
	}
	if got := f.run(f.work.Path, "rev-parse", "HEAD"); got != f.before {
		t.Fatalf("pull updated HEAD to %s after scope was revoked; want %s", got, f.before)
	}
	if got := f.run(f.work.Path, "rev-parse", "origin/main"); got != f.target {
		t.Fatalf("pull left origin/main at %s; want fetched commit %s", got, f.target)
	}
}

func TestPullRejectsPostCheckoutHook(t *testing.T) {
	f := newPullGuardFixture(t)
	hook := filepath.Join(f.hooks, "post-checkout")
	if err := os.WriteFile(hook, []byte("#!/bin/sh\nexit 1\n"), 0700); err != nil {
		t.Fatal(err)
	}
	err := OperateBranchChecked(t.Context(), f.work, &Locker{}, "pull", "", "main", "origin/main", nil)
	if err == nil || !strings.Contains(err.Error(), "post-checkout hook") {
		t.Fatalf("pull error = %v, want post-checkout hook refusal", err)
	}
	got := strings.Fields(f.run(f.work.Path, "rev-parse", "HEAD", "origin/main"))
	if len(got) != 2 || got[0] != f.before || got[1] != f.before {
		t.Fatalf("hook refusal must leave HEAD and origin/main at %s; got %v", f.before, got)
	}
}

type pullGuardFixture struct {
	work                  model.Directory
	hooks, before, target string
	run                   func(dir string, args ...string) string
}

func newPullGuardFixture(t *testing.T) pullGuardFixture {
	t.Helper()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	hooks := filepath.Join(root, "hooks")
	if err := os.Mkdir(hooks, 0700); err != nil {
		t.Fatal(err)
	}
	run := func(dir string, args ...string) string {
		t.Helper()
		data, err := Command(t.Context(), dir, args...).CombinedOutput()
		if err != nil {
			t.Fatalf("git %s: %v\n%s", args[0], err, data)
		}
		return Line(string(data))
	}

	// Railmark filters inherited GIT_CONFIG_* variables. Give both fixture Git
	// and the app a real hook directory independent of user and system config.
	run(root, "init", "--bare", "--template=", "-b", "main", "origin.git")
	run(filepath.Join(root, "origin.git"), "config", "--local", "core.hooksPath", hooks)
	clone := func(name string) {
		run(root, "clone", "--template=", "--config", "core.hooksPath="+hooks, "origin.git", name)
	}
	clone("source")
	source := filepath.Join(root, "source")
	save := func(body string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(source, "file"), []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
		run(source, "add", "file")
		run(source, "-c", "user.name=Team", "-c", "user.email=qa@example.org", "-c", "commit.gpgSign=false", "commit", "-m", body)
		run(source, "-c", "push.gpgSign=false", "push", "origin", "main")
	}
	save("initial")
	clone("work")
	work := model.Directory{Path: filepath.Join(root, "work")}
	before := run(work.Path, "rev-parse", "HEAD")
	save("changed")
	return pullGuardFixture{work: work, hooks: hooks, before: before, target: run(source, "rev-parse", "HEAD"), run: run}
}
