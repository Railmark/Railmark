package railmark

import (
	"path/filepath"
	"strings"
	"testing"
)

func TestInlineEditsChangeOnlyTheRequestedFields(t *testing.T) {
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
	id, err := store.SaveRequirement(ctx, SaveRequirementInput{
		VersionID: version, Title: "保留标题", Category: "technical", Direction: "工程效率", State: "todo",
		Background: "保留其他内容",
		Projects: []ProjectLink{
			{DirectoryID: dir.ID, Group: "frontend", State: "todo", Branch: "feature/web"},
			{DirectoryID: dir.ID, Group: "backend", State: "todo", Branch: "feature/api", BaseBranch: "main", PushTarget: "origin/feature/api"},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.UpdateDeliveryField(ctx, id, dir.ID, "backend", "state", "invalid", 1); err == nil {
		t.Fatal("accepted invalid delivery state")
	}
	if _, err := store.UpdateDeliveryField(ctx, id, dir.ID, "backend", "push_target", "invalid", 1); err == nil {
		t.Fatal("accepted unsupported delivery field")
	}
	data, err := store.UpdateDeliveryField(ctx, id, dir.ID, "backend", "state", "testing", 1)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.UpdateDeliveryField(ctx, id, dir.ID, "backend", "state", "done", 1); err == nil {
		t.Fatal("accepted stale revision on delivery update")
	}
	data, err = store.UpdateRequirementState(ctx, id, "in_progress", data.Requirements[0].Revision)
	if err != nil {
		t.Fatal(err)
	}
	data, err = store.UpdateDeliveryField(ctx, id, dir.ID, "backend", "branch", "  refs/heads/feature/new-api  ", data.Requirements[0].Revision)
	if err != nil {
		t.Fatal(err)
	}
	data, err = store.UpdateDeliveryField(ctx, id, dir.ID, "backend", "branch", "", data.Requirements[0].Revision)
	if err != nil {
		t.Fatal(err)
	}
	req := data.Requirements[0]
	if req.State != "in_progress" || req.Title != "保留标题" || req.Category != "technical" ||
		req.Direction != "工程效率" || req.Background != "保留其他内容" {
		t.Fatalf("unrelated requirement fields changed: %+v", req)
	}
	links := make(map[string]Delivery)
	for _, link := range req.Projects {
		links[link.Group] = link
	}
	if frontend := links["frontend"]; frontend.State != "todo" || frontend.Branch != "feature/web" {
		t.Fatalf("edited the wrong group: %+v", frontend)
	}
	if backend := links["backend"]; backend.State != "testing" || backend.Branch != "" ||
		backend.BaseBranch != "main" || backend.PushTarget != "origin/feature/api" {
		t.Fatalf("unexpected delivery values: %+v", backend)
	}
	if _, err := store.UpdateRequirementState(ctx, id, "in_progress", req.Revision); err != nil {
		t.Fatal(err)
	}
	logs, err := store.Logs(ctx, id)
	if err != nil || len(logs) != 5 || !strings.Contains(logs[0].Text, "feature/new-api → 未设置") ||
		!strings.Contains(logs[2].Text, "状态：待开始 → 开发中") {
		t.Fatalf("unexpected logs: %+v (%v)", logs, err)
	}
}

func TestRevisionInvariantsForNotesDeliveriesAndSubIssues(t *testing.T) {
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "railmark.sqlite3"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	versionID, err := store.SaveVersion(ctx, Version{Name: "2.0", State: "open"})
	if err != nil {
		t.Fatal(err)
	}
	dir, err := store.ImportProject(ctx, t.TempDir(), 0, "支付")
	if err != nil {
		t.Fatal(err)
	}
	reqID, err := store.SaveRequirement(ctx, SaveRequirementInput{
		VersionID: versionID, Title: "修订不变式", Category: "business", State: "todo",
		Projects: []ProjectLink{{DirectoryID: dir.ID, Group: "backend", State: "todo", Branch: "feat/v1"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	readRev := func() int64 {
		ws, err := store.Workspace(ctx)
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range ws.Requirements {
			if r.ID == reqID {
				return r.Revision
			}
		}
		t.Fatalf("requirement %d not found", reqID)
		return 0
	}
	if rev := readRev(); rev != 1 {
		t.Fatalf("initial revision = %d, want 1", rev)
	}

	// AddNote updates updated_at + logs only; revision must stay unchanged.
	if err := store.AddNote(ctx, reqID, "补充联调记录"); err != nil {
		t.Fatal(err)
	}
	if rev := readRev(); rev != 1 {
		t.Fatalf("revision after AddNote = %d, want 1", rev)
	}

	// UpdateDeliveryField must increment revision by exactly +1.
	if _, err := store.UpdateDeliveryField(ctx, reqID, dir.ID, "backend", "branch", "feat/v2", 1); err != nil {
		t.Fatal(err)
	}
	if rev := readRev(); rev != 2 {
		t.Fatalf("revision after UpdateDeliveryField = %d, want 2", rev)
	}

	// QuickCreateSubIssue must increment parent revision by exactly +1.
	if _, err := store.QuickCreateSubIssue(ctx, reqID, "子任务1", "none", "", 0, 2); err != nil {
		t.Fatal(err)
	}
	if rev := readRev(); rev != 3 {
		t.Fatalf("revision after QuickCreateSubIssue = %d, want 3", rev)
	}

	// SaveRequirement modifying only Projects must increment revision by exactly +1.
	if _, err := store.SaveRequirement(ctx, SaveRequirementInput{
		ID: reqID, Revision: 3, VersionID: versionID, Title: "修订不变式", Category: "business", State: "todo",
		Projects: []ProjectLink{{DirectoryID: dir.ID, Group: "backend", State: "testing", Branch: "feat/v2"}},
	}); err != nil {
		t.Fatal(err)
	}
	if rev := readRev(); rev != 4 {
		t.Fatalf("revision after delivery-only SaveRequirement = %d, want 4", rev)
	}

	// SaveRequirement modifying both main-table fields and Projects must increment revision by +1 (never +2).
	if _, err := store.SaveRequirement(ctx, SaveRequirementInput{
		ID: reqID, Revision: 4, VersionID: versionID, Title: "修订不变式-改", Category: "business", State: "todo",
		Projects: []ProjectLink{{DirectoryID: dir.ID, Group: "backend", State: "done", Branch: "feat/v3"}},
	}); err != nil {
		t.Fatal(err)
	}
	if rev := readRev(); rev != 5 {
		t.Fatalf("revision after combined SaveRequirement = %d, want 5", rev)
	}
}
