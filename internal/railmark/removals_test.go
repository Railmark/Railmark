package railmark

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestDeleteRequirementRemovesLogsAndDeliveriesOnly(t *testing.T) {
	ctx := t.Context()
	store := openVersionStore(t)
	version := mustSaveVersion(t, store, Version{Name: "20261202", State: "open"})
	path := t.TempDir()
	dir, err := store.ImportProject(ctx, path, 0, "订单")
	if err != nil {
		t.Fatal(err)
	}
	input := SaveRequirementInput{VersionID: version, Title: "删掉的需求", State: "todo",
		Projects: []ProjectLink{{DirectoryID: dir.ID, Group: "frontend", State: "todo"}}}
	removed, err := store.SaveRequirement(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.AddNote(ctx, removed, "备注"); err != nil {
		t.Fatal(err)
	}
	input.Title = "保留的需求"
	kept, err := store.SaveRequirement(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	logs, err := store.Logs(ctx, removed)
	if err != nil {
		t.Fatal(err)
	}

	initial, err := store.Workspace(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var removedRev int64
	for _, r := range initial.Requirements {
		if r.ID == removed {
			removedRev = r.Revision
		}
	}
	if err := store.DeleteRequirement(ctx, removed, len(logs), 1, removedRev+99); err == nil {
		t.Fatal("deleted with a stale revision")
	}
	if err := store.DeleteRequirement(ctx, removed, len(logs)-1, 1, removedRev); err == nil {
		t.Fatal("deleted with a stale log count")
	}
	if err := store.DeleteRequirement(ctx, removed, len(logs), 1, removedRev); err != nil {
		t.Fatal(err)
	}
	data, err := store.Workspace(ctx)
	if err != nil || len(data.Requirements) != 1 || data.Requirements[0].ID != kept || len(data.Projects) != 1 {
		t.Fatalf("unexpected workspace: %+v (%v)", data, err)
	}
	var orphans int
	if err := store.db.QueryRowContext(ctx, `SELECT (SELECT COUNT(*) FROM logs WHERE requirement_id=?) +
		(SELECT COUNT(*) FROM deliveries WHERE requirement_id=?)`, removed, removed).Scan(&orphans); err != nil || orphans != 0 {
		t.Fatalf("left %d records (%v)", orphans, err)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("deleting a requirement touched the directory: %v", err)
	}
	if err := store.DeleteRequirement(ctx, removed, 0, 0, 1); err == nil {
		t.Fatal("deleted the same requirement twice")
	}
}

func TestRemoveProjectAndDirectoryRejectReferences(t *testing.T) {
	ctx := t.Context()
	store := openVersionStore(t)
	version := mustSaveVersion(t, store, Version{Name: "20261202", State: "open"})
	used, err := store.ImportProject(ctx, t.TempDir(), 0, "订单")
	if err != nil {
		t.Fatal(err)
	}
	spare, err := store.ImportProject(ctx, t.TempDir(), used.ProjectID, "")
	if err != nil {
		t.Fatal(err)
	}
	lonePath := t.TempDir()
	lone, err := store.ImportProject(ctx, lonePath, 0, "旧接口")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.SaveRequirement(ctx, SaveRequirementInput{VersionID: version, Title: "在用的需求", State: "todo",
		Projects: []ProjectLink{{DirectoryID: used.ID, Group: "backend", State: "todo"}}}); err != nil {
		t.Fatal(err)
	}

	if err := store.RemoveDirectory(ctx, used.ID); err == nil || !strings.Contains(err.Error(), "在用的需求（20261202）") {
		t.Fatalf("removed a directory in use: %v", err)
	}
	if err := store.RemoveProject(ctx, used.ProjectID); err == nil || !strings.Contains(err.Error(), "在用的需求") {
		t.Fatalf("removed a project in use: %v", err)
	}
	if err := store.RemoveDirectory(ctx, lone.ID); err == nil {
		t.Fatal("removed the only directory of a project")
	}
	if err := store.RemoveDirectory(ctx, spare.ID); err != nil {
		t.Fatal(err)
	}
	if err := store.RemoveProject(ctx, lone.ProjectID); err != nil {
		t.Fatal(err)
	}
	data, err := store.Workspace(ctx)
	if err != nil || len(data.Projects) != 1 || len(data.Projects[0].Directories) != 1 || data.Projects[0].Directories[0].ID != used.ID {
		t.Fatalf("unexpected projects: %+v (%v)", data.Projects, err)
	}
	if _, err := os.Stat(lonePath); err != nil {
		t.Fatalf("removing a project touched the directory: %v", err)
	}
	if _, err := store.ImportProject(ctx, filepath.Clean(lonePath), 0, "重新导入"); err != nil {
		t.Fatalf("could not import a removed directory again: %v", err)
	}
}
