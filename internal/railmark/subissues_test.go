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

	data, err := store.QuickCreateSubIssue(ctx, parentID, "接入对账接口", "high", "李四")
	if err != nil {
		t.Fatal(err)
	}
	if len(data.Requirements) != 2 {
		t.Fatalf("expected 2 requirements, got %d", len(data.Requirements))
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

	if _, err := store.QuickCreateSubIssue(ctx, child.ID, "二级嵌套", "low", ""); err == nil {
		t.Fatal("expected error for nested sub-issue")
	}

	data, err = store.MoveRequirementState(ctx, child.ID, "in_review", 3)
	if err != nil {
		t.Fatal(err)
	}
	idx := slices.IndexFunc(data.Requirements, func(r Requirement) bool { return r.ID == child.ID })
	if data.Requirements[idx].State != "in_review" || data.Requirements[idx].SortOrder != 3 {
		t.Fatalf("move state failed: %+v", data.Requirements[idx])
	}

	data, err = store.UpdateRequirementMeta(ctx, parentID, RequirementMetaInput{
		Priority: "urgent",
		Assignee: "王五",
		Labels:   []string{"支付", "支付", "紧急"},
	})
	if err != nil {
		t.Fatal(err)
	}
	pIdx := slices.IndexFunc(data.Requirements, func(r Requirement) bool { return r.ID == parentID })
	if data.Requirements[pIdx].Priority != "urgent" || data.Requirements[pIdx].Assignee != "王五" || !slices.Equal(data.Requirements[pIdx].Labels, []string{"支付", "紧急"}) {
		t.Fatalf("meta update failed: %+v", data.Requirements[pIdx])
	}

	data, err = store.UpdateVersionHealth(ctx, verID, "at_risk")
	if err != nil {
		t.Fatal(err)
	}
	if data.Versions[0].Health != "at_risk" {
		t.Fatalf("health update failed: %+v", data.Versions[0])
	}

	if _, err := store.DeleteVersion(ctx, verID, "2.0.0", 2); err != nil {
		t.Fatalf("delete version with sub-issues failed: %v", err)
	}
}
