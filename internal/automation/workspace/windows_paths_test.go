package workspace

import (
	"os"
	"testing"
)

func TestSourceRejectsWindowsAliases(t *testing.T) {
	r, err := os.OpenRoot(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	for _, p := range []string{".git\\config", "src/file.txt:secret", ".git./config", "dir /file", "C:local.txt"} {
		if err := editSource(r, p, "", "data"); err == nil {
			t.Errorf("accepted %s", p)
		}
	}
}
