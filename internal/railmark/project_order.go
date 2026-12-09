package railmark

import (
	"context"
	"database/sql"
	"errors"
)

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

// nextProjectSortOrder puts a new project after every existing one.
func nextProjectSortOrder(ctx context.Context, tx *sql.Tx) (int64, error) {
	var next int64
	err := tx.QueryRowContext(ctx, "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM projects").Scan(&next)
	return next, err
}

// ReorderProjects stores ids as the new project order. ids must list every
// project exactly once.
func (s *Store) ReorderProjects(ctx context.Context, ids []int64) (Workspace, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Workspace{}, err
	}
	defer tx.Rollback()

	rows, err := tx.QueryContext(ctx, "SELECT id FROM projects")
	if err != nil {
		return Workspace{}, err
	}
	existing := map[int64]bool{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return Workspace{}, err
		}
		existing[id] = true
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return Workspace{}, err
	}
	if len(ids) != len(existing) {
		return Workspace{}, errors.New("项目列表已变化，请重试")
	}
	for index, id := range ids {
		if !existing[id] {
			return Workspace{}, errors.New("项目列表已变化，请重试")
		}
		delete(existing, id)
		if _, err := tx.ExecContext(ctx, "UPDATE projects SET sort_order=? WHERE id=?", index, id); err != nil {
			return Workspace{}, err
		}
	}
	if err := tx.Commit(); err != nil {
		return Workspace{}, err
	}
	return s.Workspace(ctx)
}
