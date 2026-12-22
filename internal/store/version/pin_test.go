package version_test

import (
	"path/filepath"
	"testing"

	"railmark/internal/model"
	"railmark/internal/store/sqlite"
	"railmark/internal/store/version"
	"railmark/internal/store/workspace"
)

func TestPinVersionMovesItemToFrontOfGroup(t *testing.T) {
	ctx := t.Context()
	db := openVersionDB(t)
	first := mustSaveVersion(t, db, model.Version{Name: "first", State: "open"})
	mustSaveVersion(t, db, model.Version{Name: "second", State: "open"})
	ws, err := version.Pin(ctx, db, first, true, 1)
	if err != nil {
		t.Fatal(err)
	}
	got := versionNames(ws.Versions)
	if len(got) != 2 || got[0] != "first:open" || !ws.Versions[0].Pinned || ws.Versions[1].Pinned {
		t.Fatalf("pinned versions = %v, pinned=%t %t", got, ws.Versions[0].Pinned, ws.Versions[1].Pinned)
	}
	if _, err := version.Pin(ctx, db, first, false, 1); err == nil {
		t.Fatal("accepted stale version revision on pin")
	}
	ws, err = version.Pin(ctx, db, first, false, ws.Versions[0].Revision)
	if err != nil {
		t.Fatal(err)
	}
	if ws.Versions[0].Pinned || ws.Versions[1].Pinned {
		t.Fatalf("unpinned versions still pinned: %+v", ws.Versions)
	}
}

func TestVersionSortModePersistsAcrossReopen(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "railmark.sqlite3")
	db, err := sqlite.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := version.SortMode(ctx, db); err != nil || got != "custom" {
		t.Fatalf("default sort mode = %q, %v", got, err)
	}
	if err := version.SetSortMode(ctx, db, "name"); err != nil {
		t.Fatal(err)
	}
	if err := version.SetSortMode(ctx, db, "invalid"); err == nil {
		t.Fatal("saved an invalid sort mode")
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
	if ws.VersionSortMode != "name" {
		t.Fatalf("saved sort mode = %q", ws.VersionSortMode)
	}
	if err := version.SetSortMode(ctx, db, "created"); err != nil {
		t.Fatal(err)
	}
	if got, err := version.SortMode(ctx, db); err != nil || got != "created" {
		t.Fatalf("updated sort mode = %q, %v", got, err)
	}
}

func TestReorderVersionsMovesToFrontOfGroupAndKeepsEmptyReleaseDate(t *testing.T) {
	ctx := t.Context()
	db := openVersionDB(t)
	openID := mustSaveVersion(t, db, model.Version{Name: "now", State: "open"})
	shipped := mustSaveVersion(t, db, model.Version{Name: "shipped", State: "released"})
	ws, err := version.Reorder(ctx, db, []model.VersionPlacement{
		{ID: openID, State: "released"},
		{ID: shipped, State: "released"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(ws.Versions) != 2 || ws.Versions[0].ID != openID || ws.Versions[0].State != "released" || ws.Versions[0].ReleaseDate != "" || ws.Versions[1].ID != shipped {
		t.Fatalf("moved to released = %+v", ws.Versions)
	}
	ws, err = version.Reorder(ctx, db, []model.VersionPlacement{
		{ID: openID, State: "open"},
		{ID: shipped, State: "released"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if ws.Versions[0].ID != openID || ws.Versions[0].State != "open" || ws.Versions[1].State != "released" {
		t.Fatalf("moved back to open = %+v", ws.Versions)
	}
}
