package railmark

import (
	"path/filepath"
	"testing"
)

func TestPinVersionMovesItemToFrontOfGroup(t *testing.T) {
	ctx := t.Context()
	store := openVersionStore(t)
	first := mustSaveVersion(t, store, Version{Name: "first", State: "open"})
	mustSaveVersion(t, store, Version{Name: "second", State: "open"})
	workspace, err := store.PinVersion(ctx, first, true)
	if err != nil {
		t.Fatal(err)
	}
	got := versionNames(workspace.Versions)
	if len(got) != 2 || got[0] != "first:open" || !workspace.Versions[0].Pinned || workspace.Versions[1].Pinned {
		t.Fatalf("pinned versions = %v, pinned=%t %t", got, workspace.Versions[0].Pinned, workspace.Versions[1].Pinned)
	}
	workspace, err = store.PinVersion(ctx, first, false)
	if err != nil {
		t.Fatal(err)
	}
	if workspace.Versions[0].Pinned || workspace.Versions[1].Pinned {
		t.Fatalf("unpinned versions still pinned: %+v", workspace.Versions)
	}
}

func TestVersionSortModePersistsAcrossReopen(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "railmark.sqlite3")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := store.VersionSortMode(ctx); err != nil || got != "custom" {
		t.Fatalf("default sort mode = %q, %v", got, err)
	}
	if err := store.SetVersionSortMode(ctx, "name"); err != nil {
		t.Fatal(err)
	}
	if err := store.SetVersionSortMode(ctx, "invalid"); err == nil {
		t.Fatal("saved an invalid sort mode")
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
	if workspace.VersionSortMode != "name" {
		t.Fatalf("saved sort mode = %q", workspace.VersionSortMode)
	}
	if err := store.SetVersionSortMode(ctx, "created"); err != nil {
		t.Fatal(err)
	}
	if got, err := store.VersionSortMode(ctx); err != nil || got != "created" {
		t.Fatalf("updated sort mode = %q, %v", got, err)
	}
}

func TestReorderVersionsMovesToFrontOfGroupAndKeepsEmptyReleaseDate(t *testing.T) {
	ctx := t.Context()
	store := openVersionStore(t)
	openID := mustSaveVersion(t, store, Version{Name: "now", State: "open"})
	shipped := mustSaveVersion(t, store, Version{Name: "shipped", State: "released"})
	workspace, err := store.ReorderVersions(ctx, []VersionPlacement{
		{ID: openID, State: "released"},
		{ID: shipped, State: "released"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(workspace.Versions) != 2 || workspace.Versions[0].ID != openID || workspace.Versions[0].State != "released" || workspace.Versions[0].ReleaseDate != "" || workspace.Versions[1].ID != shipped {
		t.Fatalf("moved to released = %+v", workspace.Versions)
	}
	workspace, err = store.ReorderVersions(ctx, []VersionPlacement{
		{ID: openID, State: "open"},
		{ID: shipped, State: "released"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if workspace.Versions[0].ID != openID || workspace.Versions[0].State != "open" || workspace.Versions[1].State != "released" {
		t.Fatalf("moved back to open = %+v", workspace.Versions)
	}
}
