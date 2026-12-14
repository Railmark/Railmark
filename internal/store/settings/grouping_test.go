package settings_test

import (
	"database/sql"
	"path/filepath"
	"testing"

	"railmark/internal/store/settings"
	"railmark/internal/store/sqlite"
	"railmark/internal/store/workspace"
)

func TestProjectGroupingPersistsAcrossReopen(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "railmark.sqlite3")
	read := func(db *sql.DB, want bool) {
		t.Helper()
		ws, err := workspace.ReadFromDB(ctx, db)
		if err != nil || ws.ProjectGrouping != want {
			t.Fatalf("project grouping = %t, error = %v; want %t", ws.ProjectGrouping, err, want)
		}
	}

	db, err := sqlite.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	read(db, false)
	for _, enabled := range []bool{true, false} {
		if err := settings.SetProjectGrouping(ctx, db, enabled); err != nil {
			t.Fatal(err)
		}
		if err := db.Close(); err != nil {
			t.Fatal(err)
		}
		db, err = sqlite.Open(path)
		if err != nil {
			t.Fatal(err)
		}
		read(db, enabled)
	}
	defer db.Close()
}
