package sqlite

import (
	"database/sql"
	"strings"
)

func migrateDualSyncConstraints(db *sql.DB) error {
	if err := rebuildDeliveriesIfNarrow(db); err != nil {
		return err
	}
	return rebuildLogsIfNarrow(db)
}

func rebuildDeliveriesIfNarrow(db *sql.DB) error {
	var ddl string
	err := db.QueryRow("SELECT sql FROM sqlite_master WHERE type='table' AND name='deliveries'").Scan(&ddl)
	if err == sql.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	if strings.Contains(ddl, "'in_review'") {
		return nil
	}
	if _, err := db.Exec("PRAGMA foreign_keys = OFF"); err != nil {
		return err
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	for _, stmt := range []string{
		`CREATE TABLE deliveries_new (
			requirement_id INTEGER NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
			directory_id INTEGER NOT NULL REFERENCES directories(id),
			group_name TEXT NOT NULL CHECK (group_name IN ('frontend', 'backend')),
			state TEXT NOT NULL CHECK (state IN ('backlog', 'todo', 'in_progress', 'in_review', 'testing', 'done', 'canceled')),
			branch TEXT NOT NULL DEFAULT '',
			base_branch TEXT NOT NULL DEFAULT '',
			push_target TEXT NOT NULL DEFAULT '',
			PRIMARY KEY (requirement_id, directory_id, group_name)
		)`,
		`INSERT INTO deliveries_new (requirement_id, directory_id, group_name, state, branch, base_branch, push_target)
			SELECT requirement_id, directory_id, group_name, state, branch, base_branch, push_target FROM deliveries`,
		"DROP TABLE deliveries",
		"ALTER TABLE deliveries_new RENAME TO deliveries",
	} {
		if _, err := tx.Exec(stmt); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func rebuildLogsIfNarrow(db *sql.DB) error {
	var ddl string
	err := db.QueryRow("SELECT sql FROM sqlite_master WHERE type='table' AND name='logs'").Scan(&ddl)
	if err == sql.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	if strings.Contains(ddl, "'bot'") {
		return nil
	}
	if _, err := db.Exec("PRAGMA foreign_keys = OFF"); err != nil {
		return err
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	for _, stmt := range []string{
		`CREATE TABLE logs_new (
			id INTEGER PRIMARY KEY,
			requirement_id INTEGER NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
			kind TEXT NOT NULL CHECK (kind IN ('system', 'note', 'bot')),
			text TEXT NOT NULL,
			created_at TEXT NOT NULL
		)`,
		`INSERT INTO logs_new (id, requirement_id, kind, text, created_at)
			SELECT id, requirement_id, kind, text, created_at FROM logs`,
		"DROP TABLE logs",
		"ALTER TABLE logs_new RENAME TO logs",
		"CREATE INDEX IF NOT EXISTS logs_requirement ON logs(requirement_id, id DESC)",
	} {
		if _, err := tx.Exec(stmt); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func migrateRequirementDualSyncColumns(tx *sql.Tx) error {
	for _, col := range []struct{ name, def string }{
		{"squad_id", "INTEGER NOT NULL DEFAULT 0"},
		{"workflow_id", "INTEGER NOT NULL DEFAULT 0"},
	} {
		if err := addRequirementColumn(tx, col.name, col.def); err != nil {
			return err
		}
	}
	return nil
}
