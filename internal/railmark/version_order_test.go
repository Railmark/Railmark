package railmark

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func openVersionStore(t *testing.T) *Store {
	t.Helper()
	store, err := Open(filepath.Join(t.TempDir(), "railmark.sqlite3"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	return store
}

func versionNames(versions []Version) []string {
	names := make([]string, len(versions))
	for i, version := range versions {
		names[i] = version.Name + ":" + version.State
	}
	return names
}

func mustSaveVersion(t *testing.T, store *Store, version Version) int64 {
	t.Helper()
	id, err := store.SaveVersion(t.Context(), version)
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

	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	workspace, err := store.Workspace(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	got := versionNames(workspace.Versions)
	want := []string{"new:open", "old:open", "shipped:released"}
	if len(got) != len(want) {
		t.Fatalf("migrated versions = %v; want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("migrated versions = %v; want %v", got, want)
		}
		if workspace.Versions[i].Pinned || workspace.Versions[i].SortOrder < 0 {
			t.Fatalf("unexpected backfill on %+v", workspace.Versions[i])
		}
	}
	if workspace.Versions[0].SortOrder != 0 || workspace.Versions[1].SortOrder != 1 || workspace.Versions[2].SortOrder != 0 {
		t.Fatalf("backfilled sort_order = %+v", workspace.Versions)
	}
}

func TestSaveVersionInsertsNewItemFirstInGroup(t *testing.T) {
	ctx := t.Context()
	store := openVersionStore(t)
	mustSaveVersion(t, store, Version{Name: "first", State: "open"})
	mustSaveVersion(t, store, Version{Name: "second", State: "open"})
	workspace, err := store.Workspace(ctx)
	if err != nil {
		t.Fatal(err)
	}
	got := versionNames(workspace.Versions)
	if len(got) != 2 || got[0] != "second:open" || got[1] != "first:open" {
		t.Fatalf("new versions = %v", got)
	}
}

func TestReorderVersionsPersistsCustomOrder(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "railmark.sqlite3")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	a := mustSaveVersion(t, store, Version{Name: "a", State: "open"})
	b := mustSaveVersion(t, store, Version{Name: "b", State: "open"})
	c := mustSaveVersion(t, store, Version{Name: "c", State: "open"})
	if _, err := store.ReorderVersions(ctx, []VersionPlacement{
		{ID: a, State: "open"}, {ID: b, State: "open"}, {ID: c, State: "open"},
	}); err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	workspace, err := store.Workspace(ctx)
	if err != nil {
		t.Fatal(err)
	}
	got := versionNames(workspace.Versions)
	if len(got) != 3 || got[0] != "a:open" || got[1] != "b:open" || got[2] != "c:open" {
		t.Fatalf("reordered versions = %v", got)
	}
}

func TestReorderVersionsMovesAcrossGroupsAndChangesState(t *testing.T) {
	ctx := t.Context()
	store := openVersionStore(t)
	kept := mustSaveVersion(t, store, Version{Name: "kept", State: "open"})
	moving := mustSaveVersion(t, store, Version{Name: "moving", State: "open"})
	released := mustSaveVersion(t, store, Version{Name: "shipped", State: "released"})
	if _, err := store.ReorderVersions(ctx, []VersionPlacement{
		{ID: kept, State: "open"},
		{ID: moving, State: "released"},
		{ID: released, State: "released"},
	}); err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx)
	if err != nil {
		t.Fatal(err)
	}
	got := versionNames(workspace.Versions)
	if len(got) != 3 || got[0] != "kept:open" || got[1] != "moving:released" || got[2] != "shipped:released" {
		t.Fatalf("cross-group versions = %v", got)
	}
	if workspace.Versions[1].ID != moving {
		t.Fatalf("moved version = %+v", workspace.Versions[1])
	}
}

func TestReorderVersionsRejectsInvalidStateAndLeavesRowsUnchanged(t *testing.T) {
	ctx := t.Context()
	store := openVersionStore(t)
	first := mustSaveVersion(t, store, Version{Name: "first", State: "open"})
	second := mustSaveVersion(t, store, Version{Name: "second", State: "open"})
	before, err := store.Workspace(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.ReorderVersions(ctx, []VersionPlacement{
		{ID: first, State: "archived"}, {ID: second, State: "open"},
	}); err == nil {
		t.Fatal("accepted an invalid version state")
	}
	after, err := store.Workspace(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if versionNames(before.Versions)[0] != versionNames(after.Versions)[0] || after.Versions[0].State != "open" || after.Versions[1].State != "open" {
		t.Fatalf("rows changed after failed reorder: %v -> %v", versionNames(before.Versions), versionNames(after.Versions))
	}
}

func TestReorderVersionsRejectsInvalidDatesWhenChangingState(t *testing.T) {
	ctx := t.Context()
	store := openVersionStore(t)
	id := mustSaveVersion(t, store, Version{Name: "dated", State: "open", StartDate: "2026-12-01"})
	if _, err := store.db.ExecContext(ctx, "UPDATE versions SET release_date='2026-01-01' WHERE id=?", id); err != nil {
		t.Fatal(err)
	}
	if _, err := store.ReorderVersions(ctx, []VersionPlacement{{ID: id, State: "released"}}); err == nil {
		t.Fatal("moved a version with an invalid date range")
	}
	workspace, err := store.Workspace(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if workspace.Versions[0].State != "open" {
		t.Fatalf("state after rejected move = %q", workspace.Versions[0].State)
	}
}

