package gitops

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf8"

	"railmark/internal/model"
)

func TestGitWindowsOutput(t *testing.T) {
	if Line("D:/研发项目/支付 系统\r\n") != "D:/研发项目/支付 系统" {
		t.Error("CRLF")
	}
	if SafeRemote("ssh://git@host/srv/repo.git") != "ssh://host/srv/repo.git" {
		t.Error("SSH path or credential filtering changed")
	}
	for _, remote := range []string{"git@intranet.example:/srv/repo.git", "git@intranet.example:srv/repo.git"} {
		if SafeRemote(remote) != remote {
			t.Error(remote)
		}
	}
}

func TestUnicodeFilePatch(t *testing.T) {
	ctx := t.Context()
	dir := filepath.Join(t.TempDir(), "研发 A & B")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	d, err := model.CanonicalDirectory(dir)
	if err != nil {
		t.Fatal(err)
	}
	run := func(args ...string) string {
		out, err := Run(ctx, d, args...)
		if err != nil {
			t.Fatalf("git %s: %v", args[0], err)
		}
		return Line(out)
	}
	run("init", "--template=", "-b", "main")
	for _, name := range []string{"支付", "支付 [1].txt"} {
		if err := os.WriteFile(filepath.Join(d, name), []byte(name+"\r\n"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	run("add", "-A")
	run("-c", "user.name=Railmark Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgSign=false", "commit", "-m", "测试")
	repo := model.Directory{Path: d}
	hash := run("rev-parse", "HEAD")
	files, err := ReadCommitFiles(ctx, repo, hash)
	if err != nil || len(files.Files) != 2 {
		t.Fatal(files, err)
	}
	for i, file := range files.Files {
		patch, err := ReadFilePatch(ctx, repo, hash, i)
		if err != nil || !strings.Contains(patch.Patch, "+"+file.Path) || strings.Count(patch.Patch, "diff --git") != 1 {
			t.Fatal(err, patch)
		}
		// UTF-16 argv on Windows cannot transport a split UTF-8 rune.
		if !utf8.ValidString(strings.Join(exactPathspec(file.Path), "")) {
			t.Errorf("invalid argv for %s", file.Path)
		}
	}
}
