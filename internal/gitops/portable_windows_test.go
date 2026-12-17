package gitops

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"railmark/internal/model"
)

func TestWindowsGitDiscovery(t *testing.T) {
	root := filepath.Join(t.TempDir(), "应用 程序")
	t.Setenv("PATH", t.TempDir())
	t.Setenv("ProgramFiles", root)
	t.Setenv("ProgramFiles(x86)", "")
	t.Setenv("LOCALAPPDATA", t.TempDir())
	if _, err := InspectDirectory(t.Context(), t.TempDir()); err == nil || !strings.Contains(err.Error(), "Git for Windows") {
		t.Fatal(err)
	}
	exe := filepath.Join(root, "Git", "cmd", "git.exe")
	if err := os.MkdirAll(filepath.Dir(exe), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(exe, nil, 0600); err != nil {
		t.Fatal(err)
	}
	if got, err := Executable(); err != nil || got != exe {
		t.Fatal(got, err)
	}
}

func TestWindowsDirectory(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "研发 Project")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	real, err := model.CanonicalDirectory(dir)
	if err != nil {
		t.Fatal(err)
	}
	if !IsRoot(real, filepath.ToSlash(strings.ToLower(real))) {
		t.Fatal(real)
	}
	if IsRoot(real, filepath.Dir(real)) {
		t.Fatal("parent accepted")
	}
	for _, p := range []string{"C:/Projects/Railmark", `D:\研发项目\支付系统`, `\\server\share\project`} {
		if SafeRemote(p) != filepath.Clean(p) {
			t.Error(p)
		}
	}
}
