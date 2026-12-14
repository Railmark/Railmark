package sqlite

import "database/sql"

// migrateProjectSchema adds projects.sort_order. Existing projects keep the
// order they were listed in before (by name), so nothing moves on upgrade.
func migrateProjectSchema(tx *sql.Tx) error {
	var exists bool
	if err := tx.QueryRow("SELECT EXISTS (SELECT 1 FROM pragma_table_info('projects') WHERE name='sort_order')").Scan(&exists); err != nil {
		return err
	}
	if exists {
		return migrateProjectSettings(tx)
	}
	if _, err := tx.Exec("ALTER TABLE projects ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0"); err != nil {
		return err
	}
	rows, err := tx.Query("SELECT id FROM projects ORDER BY name COLLATE NOCASE, id")
	if err != nil {
		return err
	}
	var ids []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for index, id := range ids {
		if _, err := tx.Exec("UPDATE projects SET sort_order=? WHERE id=?", index, id); err != nil {
			return err
		}
	}
	return migrateProjectSettings(tx)
}

func migrateProjectSettings(tx *sql.Tx) error {
	columns := [][2]string{
		{"default_group", "TEXT NOT NULL DEFAULT ''"},
		{"default_base_branch", "TEXT NOT NULL DEFAULT ''"},
		{"branch_prefix", "TEXT NOT NULL DEFAULT ''"},
		{"verify_command", "TEXT NOT NULL DEFAULT ''"},
	}
	for _, col := range columns {
		var exists bool
		if err := tx.QueryRow("SELECT EXISTS (SELECT 1 FROM pragma_table_info('projects') WHERE name=?)", col[0]).Scan(&exists); err != nil {
			return err
		}
		if exists {
			continue
		}
		if _, err := tx.Exec("ALTER TABLE projects ADD COLUMN " + col[0] + " " + col[1]); err != nil {
			return err
		}
	}
	return nil
}
