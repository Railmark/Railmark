package railmark

import (
	"database/sql"
	"path/filepath"
	"slices"
	"testing"
)

func TestLegacyFourStateSchemaMigratesSafely(t *testing.T) {
	ctx := t.Context()
	dbPath := filepath.Join(t.TempDir(), "legacy.sqlite3")
	legacy, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatal(err)
	}
	_, err = legacy.Exec(`
		PRAGMA foreign_keys = ON;
		CREATE TABLE versions (
			id INTEGER PRIMARY KEY,
			name TEXT NOT NULL UNIQUE,
			state TEXT NOT NULL CHECK (state IN ('open', 'released')),
			start_date TEXT NOT NULL DEFAULT '',
			release_date TEXT NOT NULL DEFAULT '',
			description TEXT NOT NULL DEFAULT '',
			sort_order INTEGER NOT NULL DEFAULT 0,
			pinned INTEGER NOT NULL DEFAULT 0
		);
		CREATE TABLE projects (
			id INTEGER PRIMARY KEY,
			name TEXT NOT NULL,
			sort_order INTEGER NOT NULL DEFAULT 0
		);
		CREATE TABLE directories (
			id INTEGER PRIMARY KEY,
			project_id INTEGER NOT NULL REFERENCES projects(id),
			path TEXT NOT NULL UNIQUE,
			remote TEXT NOT NULL DEFAULT '',
			common_dir TEXT NOT NULL DEFAULT ''
		);
		CREATE TABLE requirements (
			id INTEGER PRIMARY KEY,
			version_id INTEGER NOT NULL REFERENCES versions(id),
			title TEXT NOT NULL,
			category TEXT NOT NULL DEFAULT '' CHECK (category IN ('', 'business', 'technical')),
			direction TEXT NOT NULL DEFAULT '',
			state TEXT NOT NULL CHECK (state IN ('todo', 'in_progress', 'testing', 'done')),
			background TEXT NOT NULL DEFAULT '',
			implementation TEXT NOT NULL DEFAULT '',
			scope TEXT NOT NULL DEFAULT '',
			acceptance TEXT NOT NULL DEFAULT '',
			source_url TEXT NOT NULL DEFAULT '',
			updated_at TEXT NOT NULL
		);
		CREATE TABLE deliveries (
			requirement_id INTEGER NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
			directory_id INTEGER NOT NULL REFERENCES directories(id),
			group_name TEXT NOT NULL CHECK (group_name IN ('frontend', 'backend')),
			state TEXT NOT NULL CHECK (state IN ('todo', 'in_progress', 'testing', 'done')),
			branch TEXT NOT NULL DEFAULT '',
			base_branch TEXT NOT NULL DEFAULT '',
			push_target TEXT NOT NULL DEFAULT '',
			PRIMARY KEY (requirement_id, directory_id, group_name)
		);
		CREATE TABLE logs (
			id INTEGER PRIMARY KEY,
			requirement_id INTEGER NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
			kind TEXT NOT NULL CHECK (kind IN ('system', 'note')),
			text TEXT NOT NULL,
			created_at TEXT NOT NULL
		);
		CREATE TABLE preferences (
			key TEXT PRIMARY KEY,
			value INTEGER NOT NULL
		);
		INSERT INTO versions (id, name, state) VALUES (1, 'v1.0', 'open');
		INSERT INTO projects (id, name) VALUES (1, 'API');
		INSERT INTO directories (id, project_id, path) VALUES (1, 1, '/tmp/api');
		INSERT INTO requirements (id, version_id, title, state, updated_at) VALUES (5, 1, '老需求', 'todo', '2026-01-01T00:00:00Z');
		INSERT INTO deliveries (requirement_id, directory_id, group_name, state, branch) VALUES (5, 1, 'backend', 'todo', 'feat/old');
		INSERT INTO logs (requirement_id, kind, text, created_at) VALUES (5, 'note', '保留日志', '2026-01-01T00:00:00Z');
	`)
	if err != nil {
		t.Fatal(err)
	}
	if err := legacy.Close(); err != nil {
		t.Fatal(err)
	}

	store, err := Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	var fkViolations int
	if err := store.db.QueryRowContext(ctx, "SELECT COUNT(*) FROM pragma_foreign_key_check").Scan(&fkViolations); err != nil || fkViolations != 0 {
		t.Fatalf("foreign key check failed: count=%d err=%v", fkViolations, err)
	}

	data, err := store.Workspace(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(data.Versions) != 1 || data.Versions[0].Health != "on_track" {
		t.Fatalf("unexpected migrated version: %+v", data.Versions)
	}
	if len(data.Requirements) != 1 || data.Requirements[0].Key != "RM-5" || data.Requirements[0].Priority != "none" {
		t.Fatalf("unexpected migrated requirement: %+v", data.Requirements)
	}

	dirPath := t.TempDir()
	newDir, err := store.ImportProject(ctx, dirPath, 0, "Web")
	if err != nil {
		t.Fatal(err)
	}
	for _, st := range []string{"backlog", "in_review", "canceled"} {
		id, err := store.SaveRequirement(ctx, SaveRequirementInput{
			VersionID: 1,
			Title:     "状态-" + st,
			State:     st,
			Priority:  "high",
			Assignee:  "张三",
			Labels:    []string{"核心", "P0"},
			Projects:  []ProjectLink{{DirectoryID: newDir.ID, Group: "frontend", State: "todo"}},
		})
		if err != nil {
			t.Fatalf("save state %s: %v", st, err)
		}
		if id <= 5 {
			t.Fatalf("expected id > 5, got %d", id)
		}
	}

	data, err = store.Workspace(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(data.Requirements) != 4 {
		t.Fatalf("expected 4 requirements, got %d", len(data.Requirements))
	}
	if !slices.Equal(data.Requirements[0].Labels, []string{"核心", "P0"}) || data.Requirements[0].Key != "RM-8" {
		t.Fatalf("unexpected new requirement metadata: %+v", data.Requirements[0])
	}
}
