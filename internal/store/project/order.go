package project

import (
	"context"
	"database/sql"

	"railmark/internal/model"
	"railmark/internal/store/workspace"
	"railmark/lib/i18n"
)

// Reorder stores ids as the new project order. ids must list every project exactly once.
func Reorder(ctx context.Context, db *sql.DB, ids []int64) (model.Workspace, error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return model.Workspace{}, err
	}
	defer tx.Rollback()

	rows, err := tx.QueryContext(ctx, "SELECT id FROM projects")
	if err != nil {
		return model.Workspace{}, err
	}
	existing := map[int64]bool{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return model.Workspace{}, err
		}
		existing[id] = true
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return model.Workspace{}, err
	}
	if len(ids) != len(existing) {
		return model.Workspace{}, i18n.New("项目列表已变化，请重试")
	}
	for index, id := range ids {
		if !existing[id] {
			return model.Workspace{}, i18n.New("项目列表已变化，请重试")
		}
		delete(existing, id)
		if _, err := tx.ExecContext(ctx, "UPDATE projects SET sort_order=? WHERE id=?", index, id); err != nil {
			return model.Workspace{}, err
		}
	}
	if err := tx.Commit(); err != nil {
		return model.Workspace{}, err
	}
	return workspace.ReadFromDB(ctx, db)
}
