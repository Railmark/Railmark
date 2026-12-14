package railmark

import (
	"context"
	"path/filepath"
	"testing"

	"railmark/internal/gitops"
	"railmark/internal/store/sqlite"
)

var schema = sqlite.SchemaSQL

func git(ctx context.Context, path string, args ...string) (string, error) {
	return gitops.Run(ctx, path, args...)
}

func gitLine(value string) string {
	return gitops.Line(value)
}

func (s *Store) lockGitDirectory(path string) (func(), error) {
	return s.gitLocker.Lock(path)
}

func openVersionStore(t *testing.T) *Store {
	t.Helper()
	store, err := Open(filepath.Join(t.TempDir(), "railmark.sqlite3"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	return store
}

func mustSaveVersion(t *testing.T, store *Store, version Version) int64 {
	t.Helper()
	id, err := store.SaveVersion(t.Context(), version)
	if err != nil {
		t.Fatal(err)
	}
	return id
}
