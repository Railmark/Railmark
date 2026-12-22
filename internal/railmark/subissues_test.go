package railmark

import (
	"path/filepath"
	"slices"
	"testing"
)

func TestSubIssuesMetaMoveAndVersionHealth(t *testing.T) {
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "railmark.sqlite3"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	verID, err := store.SaveVersion(ctx, Version{Name: "2.0.0", State: "open"})
	if err != nil {
		t.Fatal(err)
	}
	dir, err := store.ImportProject(ctx, t.TempDir(), 0, "Core")
	if err != nil {
		t.Fatal(err)
	}
	parentID, err := store.SaveRequirement(ctx, SaveRequirementInput{
		VersionID: verID,
		Title:     "支付重构",
		State:     "todo",
		Projects:  []ProjectLink{{DirectoryID: dir.ID, Group: "backend", State: "todo"}},
	})
	if err != nil {
		t.Fatal(err)
	}

	data, err := store.QuickCreateSubIssue(ctx, parentID, "接入对账接口", "high", "李四", 0, 1)
	if err != nil {
		t.Fatal(err)
	}
	if len(data.Requirements) != 2 {
		t.Fatalf("expected 2 requirements, got %d", len(data.Requirements))
	}
	if _, err := store.QuickCreateSubIssue(ctx, parentID, "过期父修订", "low", "", 0, 1); err == nil {
		t.Fatal("expected conflict for stale parent revision")
	}
	var child Requirement
	for _, r := range data.Requirements {
		if r.ParentID == parentID {
			child = r
		}
	}
	if child.ID == 0 || child.Key != "RM-2" || child.VersionID != verID || child.Priority != "high" || child.Assignee != "李四" {
		t.Fatalf("unexpected sub-issue: %+v", child)
	}

	if _, err := store.QuickCreateSubIssue(ctx, child.ID, "二级嵌套", "low", "", 0, child.Revision); err == nil {
		t.Fatal("expected error for nested sub-issue")
	}

	data, err = store.MoveRequirementState(ctx, child.ID, "in_review", 3, child.Revision)
	if err != nil {
		t.Fatal(err)
	}
	idx := slices.IndexFunc(data.Requirements, func(r Requirement) bool { return r.ID == child.ID })
	if data.Requirements[idx].State != "in_review" || data.Requirements[idx].SortOrder != 3 {
		t.Fatalf("move state failed: %+v", data.Requirements[idx])
	}

	data, err = store.UpdateVersionHealth(ctx, verID, "at_risk", 1)
	if err != nil {
		t.Fatal(err)
	}
	if data.Versions[0].Health != "at_risk" {
		t.Fatalf("health update failed: %+v", data.Versions[0])
	}
	if _, err := store.UpdateVersionHealth(ctx, verID, "off_track", 1); err == nil {
		t.Fatal("accepted stale version revision on health update")
	}

	if _, err := store.DeleteVersion(ctx, verID, "2.0.0", 2, data.Versions[0].Revision); err == nil {
		t.Fatal("deleted version with sub-issues")
	}
}
