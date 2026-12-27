package railmark

import (
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
)

func TestRequirementFieldsSurviveMigrationAndEdits(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "railmark.sqlite3")
	legacy, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	legacySchema := strings.NewReplacer(
		"    category TEXT NOT NULL DEFAULT '' CHECK (category IN ('', 'business', 'fix', 'technical', 'experience')),\n", "",
		"    implementation TEXT NOT NULL DEFAULT '',\n", "",
	).Replace(schema)
	if _, err := legacy.Exec(legacySchema + `
		INSERT INTO versions (id, name, state) VALUES (1, '20261130', 'open');
		INSERT INTO requirements (id, version_id, title, direction, state, updated_at)
			VALUES (1, 1, '旧需求', '订单管理', 'todo', '2026-11-17');
		INSERT INTO logs (requirement_id, kind, text, created_at) VALUES (1, 'note', '旧日志', '2026-11-17');
	`); err != nil {
		t.Fatal(err)
	}
	if err := legacy.Close(); err != nil {
		t.Fatal(err)
	}
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	data, err := store.Workspace(ctx)
	if err != nil || len(data.Requirements) != 1 || data.Requirements[0].Category != "" ||
		data.Requirements[0].Implementation != "" || data.Requirements[0].Direction != "订单管理" || data.Requirements[0].LatestLog != "旧日志" {
		t.Fatalf("old requirement not preserved: %+v (%v)", data, err)
	}
	dir, err := store.ImportProject(ctx, t.TempDir(), 0, "示例项目")
	if err != nil {
		t.Fatal(err)
	}
	input := SaveRequirementInput{
		ID: 1, Revision: data.Requirements[0].Revision, VersionID: 1, Title: "旧需求", Category: "technical", Direction: "订单管理", State: "todo",
		Implementation: "  先检查订单状态\n再写入操作记录  ",
		Projects:       []ProjectLink{{DirectoryID: dir.ID, Group: "backend", State: "todo"}},
	}
	if _, err := store.SaveRequirement(ctx, input); err != nil {
		t.Fatal(err)
	}
	input.ID, input.Title, input.Category = 0, "敏感接口留痕", "business"
	input.Implementation = "校验权限后记录操作"
	business, err := store.SaveRequirement(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	input.Category = "invalid"
	if _, err := store.SaveRequirement(ctx, input); err == nil {
		t.Fatal("saved an unknown category")
	}
	reopened, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	data, err = reopened.Workspace(ctx)
	if err != nil || len(data.Requirements) != 2 {
		t.Fatalf("unexpected workspace: %+v (%v)", data, err)
	}
	items := make(map[int64]Requirement)
	for _, item := range data.Requirements {
		items[item.ID] = item
	}
	if items[1].Category != "technical" || items[business].Category != "business" ||
		items[1].Implementation != "先检查订单状态\n再写入操作记录" || items[business].Implementation != "校验权限后记录操作" {
		t.Fatalf("requirement fields were not saved: %+v", items)
	}
	if log := items[1].LatestLog; !strings.Contains(log, "未分类 → 技术项目") || !strings.Contains(log, "更新实现逻辑") {
		t.Fatalf("field changes missing from history: %q", log)
	}
}

func TestExpandRequirementCategoriesPreservesDocumentsAndPlanning(t *testing.T) {
	path := filepath.Join(t.TempDir(), "two-types.sqlite")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	old := strings.Replace(schema, "'business', 'fix', 'technical', 'experience'", "'business', 'technical'", 1)
	_, err = db.Exec(old + `
		ALTER TABLE requirements ADD COLUMN body_document TEXT NOT NULL DEFAULT '';
		ALTER TABLE requirements ADD COLUMN planned_date TEXT;
		ALTER TABLE requirements ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
		INSERT INTO versions (id,name,state) VALUES (7,'V7','open');
		INSERT INTO requirements(id,version_id,issue_key,parent_id,title,category,state,updated_at,body_document,revision,planned_date)
		VALUES (1,7,'RM-1',NULL,'旧分类','business','todo','2026-12-01','{"type":"doc","content":[]}',17,'2026-12-25'),
		       (2,7,'RM-2',1,'子任务','','todo','2026-12-01','',3,NULL);
		INSERT INTO logs(requirement_id,kind,text,created_at) VALUES(2,'note','原备注','2026-12-01');
	`)
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	ctx := t.Context()
	for round := 0; round < 2; round++ {
		store, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		data, err := store.Workspace(ctx)
		if err != nil {
			t.Fatal(err)
		}
		items := make(map[string]Requirement)
		for _, r := range data.Requirements {
			items[r.Key] = r
		}
		p, c := items["RM-1"], items["RM-2"]
		if p.Category != "business" || p.VersionID != 7 || p.Revision != 17 || p.PlannedDate != "2026-12-25" ||
			p.BodyDocument != `{"type":"doc","content":[]}` || c.ParentID != 1 || c.Category != "" || c.LatestLog != "原备注" {
			t.Fatalf("changed legacy issues: %+v", data.Requirements)
		}
		for _, category := range []string{"fix", "experience"} {
			if round == 0 {
				_, err = store.SaveRequirement(ctx, SaveRequirementInput{Title: category, Category: category, State: "todo", Direction: "订单", Background: "原文"})
				if err != nil {
					t.Fatal(err)
				}
			} else {
				found := false
				for _, r := range data.Requirements {
					if r.Category == category && r.Title == category {
						found = true
					}
				}
				if !found {
					t.Fatalf("missing %s after reopen", category)
				}
			}
		}
		store.Close()
	}
}
