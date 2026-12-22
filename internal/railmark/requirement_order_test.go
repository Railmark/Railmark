package railmark

import (
	"fmt"
	"path/filepath"
	"testing"
)

func TestInlineEditsKeepRequirementOrder(t *testing.T) {
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "railmark.sqlite3"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	version, err := store.SaveVersion(ctx, Version{Name: "1.0", State: "open"})
	if err != nil {
		t.Fatal(err)
	}
	dir, err := store.ImportProject(ctx, t.TempDir(), 0, "订单")
	if err != nil {
		t.Fatal(err)
	}
	var ids []int64
	for i := range 3 {
		id, err := store.SaveRequirement(ctx, SaveRequirementInput{
			VersionID: version, Title: fmt.Sprintf("需求 %d", i+1), State: "todo",
			Projects: []ProjectLink{{DirectoryID: dir.ID, Group: "backend", State: "todo", Branch: fmt.Sprintf("feature/%d", i+1)}},
		})
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, id)
	}
	// 让旧的更新时间都早于这次编辑，按 updated_at 排序时被编辑的需求会跳到第一行。
	if _, err := store.db.ExecContext(ctx, "UPDATE requirements SET updated_at='2026-01-01T00:00:00Z'"); err != nil {
		t.Fatal(err)
	}
	want := []int64{ids[2], ids[1], ids[0]}
	target := want[1]

	check := func(data Workspace, step string) {
		t.Helper()
		var got []int64
		for _, item := range data.Requirements {
			got = append(got, item.ID)
		}
		if fmt.Sprint(got) != fmt.Sprint(want) {
			t.Fatalf("%s changed the requirement order: got %v, want %v", step, got, want)
		}
	}
	revOf := func(ws Workspace) int64 {
		for _, item := range ws.Requirements {
			if item.ID == target {
				return item.Revision
			}
		}
		return 0
	}
	initial, err := store.Workspace(ctx)
	if err != nil {
		t.Fatal(err)
	}
	data, err := store.UpdateDeliveryField(ctx, target, dir.ID, "backend", "state", "testing", revOf(initial))
	if err != nil {
		t.Fatal(err)
	}
	check(data, "editing the delivery state")
	data, err = store.UpdateDeliveryField(ctx, target, dir.ID, "backend", "branch", "feature/renamed", revOf(data))
	if err != nil {
		t.Fatal(err)
	}
	check(data, "editing the delivery branch")
	data, err = store.UpdateRequirementState(ctx, target, "in_progress", revOf(data))
	if err != nil {
		t.Fatal(err)
	}
	check(data, "editing the requirement state")
}
