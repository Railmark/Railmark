package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
)

func (f *gitLab) stage(undo bool, names ...string) {
	f.t.Helper()
	if err := f.g.StagePaths(f.t.Context(), f.review().Token, names, undo); err != nil {
		f.t.Fatal(err)
	}
}
func (f *gitLab) plan() CommitPreview {
	f.t.Helper()
	p, err := f.g.PrepareCommit(f.t.Context(), f.review().Token)
	if err != nil {
		f.t.Fatal(err)
	}
	return p
}
func (f *gitLab) commit(p CommitPreview, message string) string {
	f.t.Helper()
	oid, err := f.g.ApplyGit(f.t.Context(), p.Token, GitChange{Kind: "commit", Name: message})
	if err != nil {
		f.t.Fatal(err)
	}
	return oid
}
func TestG4LiteralAndInitial(t *testing.T) {
	f := newLab(t, false)
	names := []string{"-选中 文件", "a[1]", "!important"}
	if runtime.GOOS != "windows" {
		names = append(names, "a*", "a\nb", ":(glob)*")
	}
	f.write("a1", "untouched")
	f.write(".gitignore", "hidden\n")
	f.write("hidden", "ignored")
	for _, name := range names {
		f.write(name, "initial")
	}
	for _, bad := range []string{"hidden", "../a1", "a1\x00a*", "./a1", "."} {
		if err := f.g.StagePaths(t.Context(), f.review().Token, []string{names[0], bad}, false); err == nil {
			t.Fatal("accepted", bad)
		}
		if f.git("ls-files") != "" {
			t.Fatal("partial stage")
		}
	}
	f.stage(false, names...)
	f.write(names[0], "edited")
	f.stage(true, names[0])
	data, err := os.ReadFile(filepath.Join(f.dir.Path, names[0]))
	if err != nil || string(data) != "edited" {
		t.Fatal("lost worktree edit")
	}
	f.stage(false, names[0])
	plan := f.plan()
	slices.Sort(names)
	if !slices.Equal(plan.Files, names) {
		t.Fatal(plan.Files)
	}
	oid := f.commit(plan, "首次提交\n\n核对精确路径")
	if f.git("rev-parse", "HEAD") != oid || f.refs() != "" {
		t.Fatal("unexpected head or push")
	}
	if f.git("ls-tree", "-rz", "--name-only", "HEAD") != strings.Join(names, "\x00")+"\x00" {
		t.Fatal("wrong tree")
	}
	if _, err = f.g.PrepareCommit(t.Context(), f.review().Token); err == nil {
		t.Fatal("empty index")
	}
	if _, err = f.g.ApplyGit(t.Context(), plan.Token, GitChange{Kind: "commit", Name: "repeat"}); err == nil {
		t.Fatal("replay")
	}
}
func TestG4ReviewedContentAndPartialFile(t *testing.T) {
	f := newLab(t, true)
	f.write("partial", "index\n")
	f.git("add", "partial")
	f.write("partial", "working\n")
	f.write("same", "aaaa")
	old := f.review()
	name := filepath.Join(f.dir.Path, "same")
	stat, _ := os.Stat(name)
	f.write("same", "bbbb")
	if err := os.Chtimes(name, stat.ModTime(), stat.ModTime()); err != nil {
		t.Fatal(err)
	}
	if err := f.g.StagePaths(t.Context(), old.Token, []string{"same"}, false); err == nil {
		t.Fatal("same-size content change")
	}
	for _, staged := range []bool{true, false} {
		patch, err := f.g.WorktreeFilePatch(t.Context(), f.dir.ID, "partial", false, staged)
		if err != nil || !strings.Contains(patch.Patch, map[bool]string{true: "+index", false: "+working"}[staged]) {
			t.Fatal(err, patch)
		}
	}
	f.stage(false, "same")
	plan := f.plan()
	if !slices.Equal(plan.Files, []string{"partial", "same"}) {
		t.Fatal("IDE file missing")
	}
	f.git("add", "partial")
	f.write("partial", "another\n")
	if _, err := f.g.ApplyGit(t.Context(), plan.Token, GitChange{Kind: "commit", Name: "stale"}); err == nil {
		t.Fatal("stale index")
	}
	plan = f.plan()
	oid := f.commit(plan, "仅提交暂存区")
	if f.git("show", oid+":partial") != "working" || !strings.Contains(f.git("status", "--porcelain"), " M partial") {
		t.Fatal("working copy included")
	}
	f.git("mv", "same", "新 文件")
	f.stage(true, "same", "新 文件")
	f.stage(false, "same", "新 文件")
	if !slices.Equal(f.plan().Files, []string{"same", "新 文件"}) {
		t.Fatal("rename")
	}
}
func TestG4WorktreeAndPolicy(t *testing.T) {
	f := newLab(t, true)
	main := f.dir
	extra := filepath.Join(t.TempDir(), "linked")
	f.git("worktree", "add", "-b", "linked", extra)
	var err error
	f.dir, err = f.d.current().ImportProject(t.Context(), extra, 0, "Git QA")
	if err != nil {
		t.Fatal(err)
	}
	f.write("only-here", "linked")
	f.stage(false, "only-here")
	if f.git("-C", main.Path, "ls-files") != "" {
		t.Fatal("changed other index")
	}
	f.git("config", "commit.gpgSign", "true")
	if _, err = f.g.PrepareCommit(t.Context(), f.review().Token); err == nil {
		t.Fatal("signing bypassed")
	}
	f.git("config", "commit.gpgSign", "false")
	hooks := t.TempDir()
	f.git("config", "core.hooksPath", hooks)
	if err = os.WriteFile(filepath.Join(hooks, "pre-commit"), []byte("#!/bin/sh\nexit 1\n"), 0700); err != nil {
		t.Fatal(err)
	}
	if _, err = f.g.PrepareCommit(t.Context(), f.review().Token); err == nil {
		t.Fatal("hook bypassed")
	}
	f.git("config", "--unset", "core.hooksPath")
	f.git("config", "user.email", "")
	if _, err = f.g.PrepareCommit(t.Context(), f.review().Token); err == nil {
		t.Fatal("missing email")
	}
	if f.git("ls-files") != "only-here" {
		t.Fatal("lost index")
	}
}

func TestG4RejectUntrustedFilters(t *testing.T) {
	f := newLab(t, true)
	f.write(".gitattributes", "*.bin filter=lfs\n")
	f.write("payload.bin", "sample")
	f.git("config", "filter.lfs.clean", "echo unsafe")
	if _, e := f.g.ReviewGit(t.Context(), "local", f.dir.ProjectID, f.dir.ID, f.dir.Path, "main"); e == nil || !strings.Contains(e.Error(), "LFS") {
		t.Fatal("expected safe external handoff", e)
	}
	if f.refs() != "" {
		t.Fatal("unexpected remote write")
	}
}
func TestG4ConflictAndSwitchedScope(t *testing.T) {
	f := newLab(t, true)
	f.write("draft", "stay")
	v := f.review()
	if err := f.g.ConfigureGit("other", 1, false, nil); err != nil {
		t.Fatal(err)
	}
	if err := f.g.StagePaths(t.Context(), v.Token, []string{"draft"}, false); err == nil || f.git("ls-files") != "" {
		t.Fatal("old team staged")
	}
	if err := f.g.ConfigureGit("local", 1, false, nil); err != nil {
		t.Fatal(err)
	}
	f.git("switch", "-c", "feature")
	f.write("x", "right")
	f.git("add", "x")
	f.git("commit", "-m", "right")
	f.git("switch", "main")
	f.write("x", "left")
	f.git("add", "x")
	f.git("commit", "-m", "left")
	if e := exec.Command("git", "-C", f.dir.Path, "merge", "feature").Run(); e == nil {
		t.Fatal("expected conflict")
	}
	if !strings.Contains(f.git("status", "--porcelain"), "AA") {
		t.Fatal("missing conflict")
	}
	if err := f.g.StagePaths(t.Context(), f.review().Token, []string{"draft"}, false); err == nil {
		t.Fatal("stage during conflict")
	}
	if _, err := f.g.PrepareCommit(t.Context(), f.review().Token); err == nil {
		t.Fatal("commit during conflict")
	}
}

func TestG4SigningAndLock(t *testing.T) {
	f := newLab(t, true)
	f.write("file", "one")
	f.stage(false, "file")
	v := f.review()
	f.g.gitGuard().mu.Lock()
	f.g.gitGuard().writing = true
	f.g.gitGuard().mu.Unlock()
	if _, err := f.g.PrepareCommit(t.Context(), v.Token); err == nil {
		t.Fatal("concurrent write")
	}
	f.g.gitGuard().mu.Lock()
	f.g.gitGuard().writing = false
	f.g.gitGuard().mu.Unlock()
	f.git("config", "commit.gpgSign", "")
	if _, err := f.g.PrepareCommit(t.Context(), f.review().Token); err == nil {
		t.Fatal("unknown signing setting accepted")
	}
}
