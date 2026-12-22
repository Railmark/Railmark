package railmark

import (
	"path/filepath"
	"testing"
)

func TestDeleteVersionProtectsItsRequirements(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "railmark.sqlite3")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })

	remove, err := store.SaveVersion(ctx, Version{Name: "20261116", State: "open"})
	if err != nil {
		t.Fatal(err)
	}
	keep, err := store.SaveVersion(ctx, Version{Name: "20261130", State: "open"})
	if err != nil {
		t.Fatal(err)
	}
	dir, err := store.ImportProject(ctx, t.TempDir(), 0, "订单 Web")
	if err != nil {
		t.Fatal(err)
	}
	input := SaveRequirementInput{VersionID: remove, Title: "旧需求", State: "done",
		Projects: []ProjectLink{{DirectoryID: dir.ID, Group: "frontend", State: "done", Branch: "feature/orders"}}}
	removedRequirement, err := store.SaveRequirement(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.AddNote(ctx, removedRequirement, "仅属于旧版本"); err != nil {
		t.Fatal(err)
	}
	input.VersionID, input.Title = keep, "仍在跟进的需求"
	keptRequirement, err := store.SaveRequirement(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.SelectVersion(ctx, remove); err != nil {
		t.Fatal(err)
	}

	if _, err := store.DeleteVersion(ctx, remove, "20261116", 0, 1); err == nil {
		t.Fatal("deleted without confirming the current number of requirements")
	}
	if _, err := store.DeleteVersion(ctx, remove, "已重命名", 1, 1); err == nil {
		t.Fatal("deleted a version with a different name")
	}
	before, err := store.Workspace(ctx)
	if err != nil || len(before.Versions) != 2 || len(before.Requirements) != 2 || before.LastVersionID != remove {
		t.Fatalf("failed deletion modified the workspace: %+v (%v)", before, err)
	}

	if _, err = store.DeleteVersion(ctx, remove, "20261116", 1, 1); err == nil {
		t.Fatal("deleted nonempty version")
	}
	after, err := store.Workspace(ctx)
	if err != nil || len(after.Requirements) != 2 || len(after.Versions) != 2 || keptRequirement == 0 {
		t.Fatal(after, err)
	}
	reopened, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	logs, err := reopened.Logs(ctx, removedRequirement)
	if err != nil || len(logs) < 2 {
		t.Fatalf("lost old logs: %+v (%v)", logs, err)
	}
	var deliveries int
	if err := reopened.db.QueryRowContext(ctx, "SELECT COUNT(*) FROM deliveries WHERE requirement_id=?", removedRequirement).Scan(&deliveries); err != nil || deliveries != 1 {
		t.Fatalf("lost deliveries: %d (%v)", deliveries, err)
	}

}

func TestDeleteEmptyVersionKeepsSelection(t *testing.T) {
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "railmark.sqlite3"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	keep, err := store.SaveVersion(ctx, Version{Name: "1.0", State: "open"})
	if err != nil {
		t.Fatal(err)
	}
	remove, err := store.SaveVersion(ctx, Version{Name: "2.0", State: "open"})
	if err != nil {
		t.Fatal(err)
	}
	if err := store.SelectVersion(ctx, keep); err != nil {
		t.Fatal(err)
	}
	if _, err := store.DeleteVersion(ctx, remove, "2.0", 0, 99); err == nil {
		t.Fatal("deleted version with stale revision")
	}
	after, err := store.DeleteVersion(ctx, remove, "2.0", 0, 1)
	if err != nil || after.LastVersionID != keep || len(after.Versions) != 1 {
		t.Fatalf("deleting an empty version changed selection: %+v (%v)", after, err)
	}
}
