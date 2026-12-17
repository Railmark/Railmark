package cli

import (
	"os"
	"path/filepath"
	"testing"
)

func TestFindWindowsCLI(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "工具 A")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("Path", dir)
	for _, ext := range []string{".cmd", ".exe.cmd", ".exe"} {
		file := filepath.Join(dir, "codex"+ext)
		if err := os.WriteFile(file, nil, 0600); err != nil {
			t.Fatal(err)
		}
		found := FindCLI("codex", t.TempDir())
		if ext != ".exe" && found != "" || ext == ".exe" && found != file {
			t.Fatal(found)
		}
	}
}
