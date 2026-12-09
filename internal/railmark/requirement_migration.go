package railmark

import (
	"database/sql"
	"fmt"
	"strings"
)

func migrateRequirementTableConstraint(db *sql.DB) error {
	var ddl string
	err := db.QueryRow("SELECT sql FROM sqlite_master WHERE type='table' AND name='requirements'").Scan(&ddl)
	if err == sql.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	if strings.Contains(ddl, "'backlog'") {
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

	cols, err := tableColumns(tx, "requirements")
	if err != nil {
		return err
	}
	if _, err := tx.Exec(`CREATE TABLE requirements_new (
		id INTEGER PRIMARY KEY,
		version_id INTEGER NOT NULL REFERENCES versions(id),
		title TEXT NOT NULL,
		category TEXT NOT NULL DEFAULT '' CHECK (category IN ('', 'business', 'technical')),
		direction TEXT NOT NULL DEFAULT '',
		state TEXT NOT NULL CHECK (state IN ('backlog', 'todo', 'in_progress', 'in_review', 'testing', 'done', 'canceled')),
		background TEXT NOT NULL DEFAULT '',
		implementation TEXT NOT NULL DEFAULT '',
		scope TEXT NOT NULL DEFAULT '',
		acceptance TEXT NOT NULL DEFAULT '',
		source_url TEXT NOT NULL DEFAULT '',
		issue_key TEXT NOT NULL DEFAULT '',
		parent_id INTEGER REFERENCES requirements(id) ON DELETE CASCADE,
		priority TEXT NOT NULL DEFAULT 'none' CHECK (priority IN ('none', 'low', 'medium', 'high', 'urgent')),
		assignee TEXT NOT NULL DEFAULT '',
		labels TEXT NOT NULL DEFAULT '[]',
		sort_order INTEGER NOT NULL DEFAULT 0,
		updated_at TEXT NOT NULL
	)`); err != nil {
		return err
	}

	colOr := func(name, fallback string) string {
		if cols[name] {
			return name
		}
		return fallback
	}
	copySQL := fmt.Sprintf(`INSERT INTO requirements_new
		(id, version_id, title, category, direction, state, background, implementation, scope, acceptance, source_url,
		 issue_key, parent_id, priority, assignee, labels, sort_order, updated_at)
		SELECT id, version_id, title, %s, direction, state, background, %s, scope, acceptance, source_url,
		 %s, %s, %s, %s, %s, %s, updated_at FROM requirements`,
		colOr("category", "''"),
		colOr("implementation", "''"),
		colOr("issue_key", "''"),
		colOr("parent_id", "NULL"),
		colOr("priority", "'none'"),
		colOr("assignee", "''"),
		colOr("labels", "'[]'"),
		colOr("sort_order", "0"),
	)
	if _, err := tx.Exec(copySQL); err != nil {
		return err
	}
	for _, stmt := range []string{
		"DROP TABLE requirements",
		"ALTER TABLE requirements_new RENAME TO requirements",
		"CREATE INDEX IF NOT EXISTS requirements_version ON requirements(version_id)",
		"CREATE INDEX IF NOT EXISTS requirements_parent ON requirements(parent_id)",
		"CREATE UNIQUE INDEX IF NOT EXISTS requirements_issue_key ON requirements(issue_key) WHERE issue_key <> ''",
	} {
		if _, err := tx.Exec(stmt); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func tableColumns(tx *sql.Tx, table string) (map[string]bool, error) {
	rows, err := tx.Query("SELECT name FROM pragma_table_info('" + table + "')")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	cols := make(map[string]bool)
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, err
		}
		cols[name] = true
	}
	return cols, rows.Err()
}

func migrateRequirementSchema(tx *sql.Tx) error {
	for _, col := range []struct{ name, def string }{
		{"category", "TEXT NOT NULL DEFAULT '' CHECK (category IN ('', 'business', 'technical'))"},
		{"implementation", "TEXT NOT NULL DEFAULT ''"},
		{"issue_key", "TEXT NOT NULL DEFAULT ''"},
		{"parent_id", "INTEGER REFERENCES requirements(id) ON DELETE CASCADE"},
		{"priority", "TEXT NOT NULL DEFAULT 'none' CHECK (priority IN ('none', 'low', 'medium', 'high', 'urgent'))"},
		{"assignee", "TEXT NOT NULL DEFAULT ''"},
		{"labels", "TEXT NOT NULL DEFAULT '[]'"},
		{"sort_order", "INTEGER NOT NULL DEFAULT 0"},
	} {
		if err := addRequirementColumn(tx, col.name, col.def); err != nil {
			return err
		}
	}
	if _, err := tx.Exec("UPDATE requirements SET issue_key = 'RM-' || id WHERE issue_key = ''"); err != nil {
		return err
	}
	if _, err := tx.Exec(`INSERT OR IGNORE INTO preferences (key, value)
		SELECT 'issue_seq', COALESCE(MAX(id), 0) FROM requirements`); err != nil {
		return err
	}
	if _, err := tx.Exec(`UPDATE preferences SET value = MAX(value, COALESCE((SELECT MAX(id) FROM requirements), 0))
		WHERE key = 'issue_seq'`); err != nil {
		return err
	}
	return nil
}

// Column names and definitions are fixed by the schema migrations above.
func addRequirementColumn(tx *sql.Tx, name, definition string) error {
	var exists bool
	if err := tx.QueryRow("SELECT EXISTS (SELECT 1 FROM pragma_table_info('requirements') WHERE name=?)", name).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return nil
	}
	_, err := tx.Exec("ALTER TABLE requirements ADD COLUMN " + name + " " + definition)
	return err
}
