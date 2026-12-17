package sqlite

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestOpenUpgradesLegacyConstraintsAndSyncColumns(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "legacy.sqlite3")
	legacy, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatal(err)
	}
	_, err = legacy.Exec(`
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
		CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
		CREATE TABLE directories (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, path TEXT NOT NULL UNIQUE, remote TEXT NOT NULL DEFAULT '', common_dir TEXT NOT NULL DEFAULT '');
		CREATE TABLE requirements (
			id INTEGER PRIMARY KEY,
			version_id INTEGER NOT NULL,
			title TEXT NOT NULL,
			direction TEXT NOT NULL DEFAULT '',
			state TEXT NOT NULL CHECK (state IN ('todo', 'in_progress', 'testing', 'done')),
			background TEXT NOT NULL DEFAULT '',
			scope TEXT NOT NULL DEFAULT '',
			acceptance TEXT NOT NULL DEFAULT '',
			source_url TEXT NOT NULL DEFAULT '',
			updated_at TEXT NOT NULL
		);
		CREATE TABLE deliveries (
			requirement_id INTEGER NOT NULL,
			directory_id INTEGER NOT NULL,
			group_name TEXT NOT NULL CHECK (group_name IN ('frontend', 'backend')),
			state TEXT NOT NULL CHECK (state IN ('todo', 'in_progress', 'testing', 'done')),
			branch TEXT NOT NULL DEFAULT '',
			base_branch TEXT NOT NULL DEFAULT '',
			push_target TEXT NOT NULL DEFAULT '',
			PRIMARY KEY (requirement_id, directory_id, group_name)
		);
		CREATE TABLE logs (
			id INTEGER PRIMARY KEY,
			requirement_id INTEGER NOT NULL,
			kind TEXT NOT NULL CHECK (kind IN ('system', 'note')),
			text TEXT NOT NULL,
			created_at TEXT NOT NULL
		);
		CREATE TABLE preferences (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
		INSERT INTO versions (id, name, state) VALUES (1, 'v1', 'open');
		INSERT INTO projects (id, name) VALUES (1, 'web');
		INSERT INTO directories (id, project_id, path) VALUES (1, 1, '/tmp/web');
		INSERT INTO requirements (id, version_id, title, state, updated_at) VALUES (1, 1, '旧需求', 'todo', '2026-12-01T00:00:00Z');
		INSERT INTO deliveries (requirement_id, directory_id, group_name, state, branch) VALUES (1, 1, 'frontend', 'todo', 'feat/old');
		INSERT INTO logs (id, requirement_id, kind, text, created_at) VALUES (1, 1, 'note', '旧日志', '2026-12-01T00:00:00Z');
	`)
	legacy.Close()
	if err != nil {
		t.Fatal(err)
	}

	db, err := Open(dbPath)
	if err != nil {
		t.Fatalf("Open() failed: %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	db, err = Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var retained int
	if err := db.QueryRow(`SELECT count(*) FROM requirements r JOIN deliveries d ON d.requirement_id=r.id JOIN logs l ON l.requirement_id=r.id WHERE r.issue_key='RM-1' AND d.branch='feat/old' AND l.text='旧日志'`).Scan(&retained); err != nil || retained != 1 {
		t.Fatalf("reopen lost history %d: %v", retained, err)
	}
	if _, err := db.Exec("UPDATE requirements SET version_id=NULL WHERE id=1"); err != nil {
		t.Fatal(err)
	}

	var squadID, workflowID int64
	if err := db.QueryRow("SELECT squad_id, workflow_id FROM requirements WHERE id=1").Scan(&squadID, &workflowID); err != nil {
		t.Fatalf("query squad_id/workflow_id: %v", err)
	}
	if squadID != 0 || workflowID != 0 {
		t.Fatalf("expected zero defaults, got squad=%d workflow=%d", squadID, workflowID)
	}
	if _, err := db.Exec("UPDATE deliveries SET state='in_review' WHERE requirement_id=1"); err != nil {
		t.Fatalf("expected deliveries to accept in_review: %v", err)
	}
	if _, err := db.Exec("INSERT INTO logs (requirement_id, kind, text, created_at) VALUES (1, 'bot', 'Bot 执行完成', '2026-12-16T00:00:00Z')"); err != nil {
		t.Fatalf("expected logs to accept bot kind: %v", err)
	}
}
