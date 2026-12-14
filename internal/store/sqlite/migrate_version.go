package sqlite

import "database/sql"

func migrateVersionSchema(tx *sql.Tx) error {
	added, err := addVersionColumn(tx, "sort_order", "INTEGER NOT NULL DEFAULT 0")
	if err != nil {
		return err
	}
	if err := addVersionColumnOnly(tx, "pinned", "INTEGER NOT NULL DEFAULT 0"); err != nil {
		return err
	}
	if added {
		return backfillVersionOrder(tx)
	}
	return nil
}

func migrateVersionHealth(tx *sql.Tx) error {
	return addVersionColumnOnly(tx, "health", "TEXT NOT NULL DEFAULT 'on_track' CHECK (health IN ('on_track', 'at_risk', 'off_track'))")
}

func addVersionColumn(tx *sql.Tx, name, definition string) (bool, error) {
	var exists bool
	if err := tx.QueryRow("SELECT EXISTS (SELECT 1 FROM pragma_table_info('versions') WHERE name=?)", name).Scan(&exists); err != nil {
		return false, err
	}
	if exists {
		return false, nil
	}
	_, err := tx.Exec("ALTER TABLE versions ADD COLUMN " + name + " " + definition)
	return err == nil, err
}

func addVersionColumnOnly(tx *sql.Tx, name, definition string) error {
	_, err := addVersionColumn(tx, name, definition)
	return err
}

func backfillVersionOrder(tx *sql.Tx) error {
	rows, err := tx.Query("SELECT id, state FROM versions ORDER BY state, id DESC")
	if err != nil {
		return err
	}
	defer rows.Close()

	order := map[string]int64{}
	type row struct {
		id    int64
		state string
	}
	var items []row
	for rows.Next() {
		var item row
		if err := rows.Scan(&item.id, &item.state); err != nil {
			return err
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, item := range items {
		_, err := tx.Exec("UPDATE versions SET sort_order=? WHERE id=?", order[item.state], item.id)
		if err != nil {
			return err
		}
		order[item.state]++
	}
	return nil
}
