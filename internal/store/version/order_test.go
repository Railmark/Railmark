package version_test

import (
	"database/sql"
	"path/filepath"
	"testing"

	"railmark/internal/model"
	"railmark/internal/store/sqlite"
	"railmark/internal/store/version"
	"railmark/internal/store/workspace"
)

func openVersionDB(t *testing.T) *sql.DB {
	t.Helper()
	db, err := sqlite.Open(filepath.Join(t.TempDir(), "railmark.sqlite3"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return db
}

func versionNames(versions []model.Version) []string {
	names := make([]string, len(versions))
	for i, v := range versions {
		names[i] = v.Name + ":" + v.State
	}
	return names
}

func mustSaveVersion(t *testing.T, db *sql.DB, v model.Version) int64 {
	t.Helper()
	id, err := version.Save(t.Context(), db, v)
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func TestVersionOrderMigrationBackfillsExistingRows(t *testing.T) {
	path := filepath.Join(t.TempDir(), "railmark.sqlite3")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`CREATE TABLE versions (
		id INTEGER PRIMARY KEY,
		name TEXT NOT NULL UNIQUE,
		state TEXT NOT NULL,
		start_date TEXT NOT NULL DEFAULT '',
		release_date TEXT NOT NULL DEFAULT '',
		description TEXT NOT NULL DEFAULT ''
	);
	INSERT INTO versions (id, name, state) VALUES (1, 'old', 'open'), (2, 'new', 'open'), (3, 'shipped', 'released');`)
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}

	db, err = sqlite.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	ws, err := workspace.ReadFromDB(t.Context(), db)
	if err != nil {
		t.Fatal(err)
	}
	got := versionNames(ws.Versions)
	want := []string{"new:open", "old:open", "shipped:released"}
	if len(got) != len(want) {
		t.Fatalf("migrated versions = %v; want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("migrated versions = %v; want %v", got, want)
		}
		if ws.Versions[i].Pinned || ws.Versions[i].SortOrder < 0 {
			t.Fatalf("unexpected backfill on %+v", ws.Versions[i])
		}
	}
	if ws.Versions[0].SortOrder != 0 || ws.Versions[1].SortOrder != 1 || ws.Versions[2].SortOrder != 0 {
		t.Fatalf("backfilled sort_order = %+v", ws.Versions)
	}
}

func TestSaveVersionInsertsNewItemFirstInGroup(t *testing.T) {
	ctx := t.Context()
	db := openVersionDB(t)
	mustSaveVersion(t, db, model.Version{Name: "first", State: "open"})
	mustSaveVersion(t, db, model.Version{Name: "second", State: "open"})
	ws, err := workspace.ReadFromDB(ctx, db)
	if err != nil {
		t.Fatal(err)
	}
	got := versionNames(ws.Versions)
	if len(got) != 2 || got[0] != "second:open" || got[1] != "first:open" {
		t.Fatalf("new versions = %v", got)
	}
}

func TestReorderVersionsPersistsCustomOrder(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "railmark.sqlite3")
	db, err := sqlite.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	a := mustSaveVersion(t, db, model.Version{Name: "a", State: "open"})
	b := mustSaveVersion(t, db, model.Version{Name: "b", State: "open"})
	c := mustSaveVersion(t, db, model.Version{Name: "c", State: "open"})
	if _, err := version.Reorder(ctx, db, []model.VersionPlacement{
		{ID: a, State: "open"}, {ID: b, State: "open"}, {ID: c, State: "open"},
	}); err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	db, err = sqlite.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	ws, err := workspace.ReadFromDB(ctx, db)
	if err != nil {
		t.Fatal(err)
	}
	got := versionNames(ws.Versions)
	if len(got) != 3 || got[0] != "a:open" || got[1] != "b:open" || got[2] != "c:open" {
		t.Fatalf("reordered versions = %v", got)
	}
}

func TestReorderVersionsMovesAcrossGroupsAndChangesState(t *testing.T) {
	ctx := t.Context()
	db := openVersionDB(t)
	kept := mustSaveVersion(t, db, model.Version{Name: "kept", State: "open"})
	moving := mustSaveVersion(t, db, model.Version{Name: "moving", State: "open"})
	released := mustSaveVersion(t, db, model.Version{Name: "shipped", State: "released"})
	if _, err := version.Reorder(ctx, db, []model.VersionPlacement{
		{ID: kept, State: "open"},
		{ID: moving, State: "released"},
		{ID: released, State: "released"},
	}); err != nil {
		t.Fatal(err)
	}
	ws, err := workspace.ReadFromDB(ctx, db)
	if err != nil {
		t.Fatal(err)
	}
	got := versionNames(ws.Versions)
	if len(got) != 3 || got[0] != "kept:open" || got[1] != "moving:released" || got[2] != "shipped:released" {
		t.Fatalf("cross-group versions = %v", got)
	}
	if ws.Versions[1].ID != moving {
		t.Fatalf("moved version = %+v", ws.Versions[1])
	}
}

func TestReorderVersionsRejectsInvalidStateAndLeavesRowsUnchanged(t *testing.T) {
	ctx := t.Context()
	db := openVersionDB(t)
	first := mustSaveVersion(t, db, model.Version{Name: "first", State: "open"})
	second := mustSaveVersion(t, db, model.Version{Name: "second", State: "open"})
	before, err := workspace.ReadFromDB(ctx, db)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := version.Reorder(ctx, db, []model.VersionPlacement{
		{ID: first, State: "archived"}, {ID: second, State: "open"},
	}); err == nil {
		t.Fatal("accepted an invalid version state")
	}
	after, err := workspace.ReadFromDB(ctx, db)
	if err != nil {
		t.Fatal(err)
	}
	if versionNames(before.Versions)[0] != versionNames(after.Versions)[0] || after.Versions[0].State != "open" || after.Versions[1].State != "open" {
		t.Fatalf("rows changed after failed reorder: %v -> %v", versionNames(before.Versions), versionNames(after.Versions))
	}
}

func TestReorderVersionsRejectsInvalidDatesWhenChangingState(t *testing.T) {
	ctx := t.Context()
	db := openVersionDB(t)
	id := mustSaveVersion(t, db, model.Version{Name: "dated", State: "open", StartDate: "2026-12-01"})
	if _, err := db.ExecContext(ctx, "UPDATE versions SET release_date='2026-01-01' WHERE id=?", id); err != nil {
		t.Fatal(err)
	}
	if _, err := version.Reorder(ctx, db, []model.VersionPlacement{{ID: id, State: "released"}}); err == nil {
		t.Fatal("moved a version with an invalid date range")
	}
	ws, err := workspace.ReadFromDB(ctx, db)
	if err != nil {
		t.Fatal(err)
	}
	if ws.Versions[0].State != "open" {
		t.Fatalf("state after rejected move = %q", ws.Versions[0].State)
	}
}
