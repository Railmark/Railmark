//go:build unix

package direct

import (
	"os"
	"testing"
)

func checkPrivacy(t *testing.T, path string) {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0600 {
		t.Fatalf("expected 0600 file perms, got %v", info.Mode().Perm())
	}
}
