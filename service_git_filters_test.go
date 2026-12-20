package main

import (
	"os"
	"path/filepath"
	"railmark/internal/gitops"
	"strings"
	"testing"
)

func TestR2FilterPolicy(t *testing.T) {
	for _, which := range []string{"missing", "configured", "custom", "ide", "removed", "modified", "deleted-in-index", "worktree-only"} {
		t.Run(which, func(t *testing.T) {
			f := newLab(t, true)
			before := f.review()
			attrs := "*.bin filter=lfs\n"
			if which == "custom" {
				attrs = "*.bin filter=enterprise\n"
			}
			f.write(".gitattributes", attrs)
			if which != "worktree-only" {
				f.git("add", ".gitattributes")
				f.git("commit", "-m", "attributes")
			}
			f.write("sample.bin", "sample binary body")
			if which == "configured" {
				f.git("config", "filter.lfs.clean", "exit 99")
			}
			if which == "ide" || which == "deleted-in-index" {
				f.git("add", "sample.bin")
			}
			if which == "deleted-in-index" {
				f.git("rm", ".gitattributes")
			}
			if which == "modified" {
				f.write(".gitattributes", "*.bin -filter\n")
			}
			if which == "removed" {
				mustLab(t, os.Remove(filepath.Join(f.dir.Path, ".gitattributes")))
			}
			check := f.unchanged("sample.bin")
			_, err := f.g.ReviewGit(t.Context(), "local", f.dir.ProjectID, f.dir.ID, f.dir.Path, "main")
			if err == nil || !strings.Contains(err.Error(), "LFS") {
				t.Fatal("unsafe authorization", err)
			}
			check(f.g.StagePaths(t.Context(), before.Token, []string{"sample.bin"}, false))
			s, err := f.g.InspectGit(t.Context(), "local", f.dir.ProjectID, f.dir.ID, f.dir.Path)
			if err != nil || s.Issue == "" || len(s.Branches) == 0 || s.Branch != "main" || len(s.Commits) == 0 || s.Head != f.git("rev-parse", "HEAD") {
				t.Fatal("missing read-only history", err, s.Issue)
			}
		})
	}
}

func TestR2ImportInspection(t *testing.T) {
	f := newLab(t, true)
	f.write(".gitattributes", "*.bin filter=sample\n")
	f.write("sample.bin", "initial")
	f.git("add", "sample.bin", ".gitattributes")
	f.git("commit", "-m", "initial file")
	f.write("sample.bin", "changed")
	f.git("config", "filter.sample.clean", "echo triggered > invoked; cat")
	count := gitops.CountDirty(t.Context(), f.dir.Path)
	_, e := os.Stat(filepath.Join(f.dir.Path, "invoked"))
	if !os.IsNotExist(e) || count != -1 {
		t.Fatalf("import inspection ran filter=%v count=%d", e == nil, count)
	}
}
