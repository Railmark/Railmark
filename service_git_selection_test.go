package main

import (
	"os"
	"path/filepath"
	"railmark/internal/gitops"
	"testing"
)

func mustLab(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func (f *gitLab) unchanged(names ...string) func(error) {
	snapshot := func() string {
		v := f.git("rev-parse", "HEAD") + " " + f.git("ls-files", "--stage", "-z")
		for _, name := range names {
			data, e := os.ReadFile(filepath.Join(f.dir.Path, name))
			mustLab(f.t, e)
			v += name + "=" + string(data) + "\x00"
		}
		return v
	}
	before := snapshot()
	return func(err error) {
		after := snapshot()
		f.t.Logf("blocked=%v before=%q after=%q", err, before, after)
		if err == nil || before != after {
			f.t.Fatal("unexpected write")
		}
	}
}

func TestR1Replacement(t *testing.T) {
	for _, mode := range []string{"tracked", "IDE", "reverse", "restore"} {
		t.Run(mode, func(t *testing.T) {
			f := newLab(t, true)
			path := filepath.Join(f.dir.Path, "a")
			moved := filepath.Join(f.dir.Path, "backup")
			dir := func() { mustLab(t, os.Mkdir(path, 0700)); f.write("a/one", "new"); f.write("a/two", "leave") }
			if mode == "reverse" {
				dir()
			} else {
				f.write("a", "initial")
			}
			f.git("add", "a")
			f.git("commit", "-m", "before")
			f.write("also", "pending")
			if mode == "IDE" {
				f.write("a", "ide only")
				f.git("add", "a")
				f.git("update-index", "--chmod=+x", "a")
			}
			mustLab(t, os.Rename(path, moved))
			names := []string{"a/one", "a/two", "also"}
			selected := []string{"a/one"}
			switch mode {
			case "reverse":
				f.write("a", "replacement")
				names = []string{"a", "backup/one", "backup/two", "also"}
				selected = []string{"a"}
			case "restore":
				dir()
				f.git("add", "-A", "a")
				selected = []string{"a"}
			case "IDE":
				dir()
				selected = append(selected, "also")
			default:
				dir()
			}
			check := f.unchanged(names...)
			check(f.g.StagePaths(t.Context(), f.review().Token, selected, mode == "restore"))
		})
	}
}
func TestR1IndexChangedDuringSelection(t *testing.T) {
	f := newLab(t, true)
	f.write("ide", "other")
	f.write("selected", "mine")
	err := gitops.ChangeIndex(t.Context(), f.dir, []string{"selected"}, false, func() error {
		f.git("add", "ide")
		return nil
	})
	if err == nil || f.git("ls-files") != "ide" {
		t.Fatal("missed concurrent change")
	}
}
