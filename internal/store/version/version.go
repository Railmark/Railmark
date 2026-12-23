package version

import (
	"context"
	"database/sql"
	"errors"

	"railmark/internal/model"
	"railmark/lib/i18n"
)

func Save(ctx context.Context, db *sql.DB, input model.Version) (int64, error) {
	if err := NormalizeVersion(&input); err != nil {
		return 0, err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	var id int64
	err = tx.QueryRowContext(ctx, "SELECT id FROM versions WHERE name = ? AND id <> ?", input.Name, input.ID).Scan(&id)
	if err == nil {
		return 0, i18n.New("版本名称已存在")
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return 0, err
	}

	if input.ID == 0 {
		sortOrder, err := NextSortOrder(ctx, tx, input.State, 0)
		if err != nil {
			return 0, err
		}
		result, err := tx.ExecContext(ctx, "INSERT INTO versions (name, state, start_date, release_date, description, sort_order, pinned, health, owner_id) VALUES (?, ?, ?, ?, ?, ?, 0, ?, NULLIF(?,0))",
			input.Name, input.State, input.StartDate, input.ReleaseDate, input.Description, sortOrder, input.Health, input.OwnerID)
		if err != nil {
			return 0, err
		}
		created, err := result.LastInsertId()
		if err != nil {
			return 0, err
		}
		return created, tx.Commit()
	}

	var current string
	var rev int64
	err = tx.QueryRowContext(ctx, "SELECT state, revision FROM versions WHERE id=?", input.ID).Scan(&current, &rev)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, i18n.New("版本已不存在")
	}
	if err != nil {
		return 0, err
	}
	if input.Revision <= 0 || rev != input.Revision {
		return 0, i18n.New("版本修订冲突，请刷新后核对")
	}
	if current == "released" && input.State != "open" {
		return 0, i18n.New("已发布版本请先重新打开")
	}
	query := "UPDATE versions SET name=?, state=?, start_date=?, release_date=?, description=?, health=?, owner_id=NULLIF(?,0) WHERE id=?"
	args := []any{input.Name, input.State, input.StartDate, input.ReleaseDate, input.Description, input.Health, input.OwnerID, input.ID}
	if current != input.State {
		sortOrder, err := NextSortOrder(ctx, tx, input.State, input.ID)
		if err != nil {
			return 0, err
		}
		query = "UPDATE versions SET name=?, state=?, start_date=?, release_date=?, description=?, health=?, owner_id=NULLIF(?,0), sort_order=? WHERE id=?"
		args = []any{input.Name, input.State, input.StartDate, input.ReleaseDate, input.Description, input.Health, input.OwnerID, sortOrder, input.ID}
	}
	result, err := tx.ExecContext(ctx, query, args...)
	if err != nil {
		return 0, err
	}
	if count, err := result.RowsAffected(); err != nil || count == 0 {
		return 0, i18n.New("版本已不存在")
	}
	return input.ID, tx.Commit()
}

func Select(ctx context.Context, db *sql.DB, id int64) error {
	result, err := db.ExecContext(ctx, `INSERT INTO preferences (key, value)
		SELECT 'last_version', id FROM versions WHERE id=?
		ON CONFLICT(key) DO UPDATE SET value=excluded.value`, id)
	if err != nil {
		return err
	}
	count, err := result.RowsAffected()
	if err == nil && count == 0 {
		return i18n.New("版本已不存在")
	}
	return err
}
