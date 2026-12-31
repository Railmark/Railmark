package git

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"railmark/internal/desktop"
	"railmark/internal/desktop/desktoptest"
	"railmark/internal/railmark"
)

type gitLab struct {
	t    *testing.T
	d    *desktop.Desk
	g    *GitOps
	dir  railmark.Directory
	bare string
}

func newLab(t *testing.T, initial bool) *gitLab {
	t.Helper()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	// Never inherit a test runner's worktree, index, alternate objects or credential environment.
	for _, pair := range os.Environ() {
		key, _, _ := strings.Cut(pair, "=")
		if strings.HasPrefix(strings.ToUpper(key), "GIT_") {
			t.Setenv(key, "")
			if err := os.Unsetenv(key); err != nil {
				t.Fatal(err)
			}
		}
	}
	t.Setenv("HOME", root)
	t.Setenv("USERPROFILE", root)
	t.Setenv("XDG_CONFIG_HOME", root)
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	t.Setenv("GIT_CONFIG_GLOBAL", os.DevNull)
	d := desktop.NewDesk(t.TempDir())
	desktoptest.Start(t, d)
	t.Cleanup(d.Spaces.Close)
	if err = d.SelectSpace(1, d.Spaces.Key(1)); err != nil {
		t.Fatal(err)
	}
	f := &gitLab{t: t, d: d, g: New(d), bare: filepath.Join(root, "remote.git")}
	f.dir.Path = root
	f.git("init", "--bare", "--template=", "-b", "main", f.bare)
	f.git("init", "--template=", "-b", "main", "checkout")
	f.dir.Path = filepath.Join(root, "checkout")
	f.git("config", "user.name", "Railmark Test")
	f.git("config", "user.email", "qa@example.invalid")
	f.git("config", "commit.gpgSign", "false")
	// Use the same line endings for fixture commands and the app's Git process.
	f.git("config", "core.autocrlf", "false")
	f.git("remote", "add", "origin", f.bare)
	if initial {
		f.git("commit", "--allow-empty", "-m", "initial")
	}
	f.dir, err = d.Spaces.Current().ImportProject(t.Context(), f.dir.Path, 0, "Git QA")
	if err != nil {
		t.Fatal(err)
	}
	if err = f.g.ConfigureGit("local", 1, false, nil); err != nil {
		t.Fatal(err)
	}
	return f
}
func (f *gitLab) git(args ...string) string {
	f.t.Helper()
	cmd := exec.Command("git", append([]string{"-C", f.dir.Path}, args...)...)
	data, err := cmd.Output()
	if err != nil {
		f.t.Fatal(args[0], err)
	}
	return strings.TrimSuffix(string(data), "\n")
}
func (f *gitLab) write(name, data string) {
	f.t.Helper()
	if err := os.WriteFile(filepath.Join(f.dir.Path, name), []byte(data), 0600); err != nil {
		f.t.Fatal(err)
	}
}
func (f *gitLab) review() GitReview {
	f.t.Helper()
	v, err := f.g.ReviewGit(f.t.Context(), "local", f.dir.ProjectID, f.dir.ID, f.dir.Path, "main")
	if err != nil {
		f.t.Fatal(err)
	}
	return v
}
func (f *gitLab) refs() string {
	return f.git("--git-dir="+f.bare, "for-each-ref", "--format=%(objectname) %(refname)")
}
func (f *gitLab) issue(branch, target string) int64 {
	id, err := f.d.Spaces.Current().SaveRequirement(f.t.Context(), railmark.SaveRequirementInput{
		Title: "交付", State: "in_progress", Projects: []railmark.ProjectLink{{DirectoryID: f.dir.ID, Group: "frontend", State: "in_progress", Branch: branch, BaseBranch: "main", PushTarget: target}},
	})
	if err != nil {
		f.t.Fatal(err)
	}
	return id
}
func TestG1NoGenericPush(t *testing.T) {
	for _, target := range []string{"feature/a", "origin/feature/a", ""} {
		t.Run("target-"+target, func(t *testing.T) {
			f := newLab(t, true)
			f.git("branch", "feature/a")
			f.git("switch", "-c", "feature/b")
			f.git("commit", "--allow-empty", "-m", "only B")
			f.issue("feature/a", target)
			v := f.review()
			before := f.refs()
			_, err := f.g.ApplyGit(t.Context(), v.Token, GitChange{Kind: "push", Ref: target})
			if err == nil || before != f.refs() {
				t.Errorf("unconfirmed checkout %s %s wrote %s", v.Snapshot.Branch, v.Snapshot.Head, f.refs())
			}
		})
	}
}
