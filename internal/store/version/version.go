package version

import (
	"context"
	"database/sql"
	"errors"

	"railmark/internal/model"
)

func Save(ctx context.Context, db *sql.DB, input model.Version) (int64, error) {
	if err := NormalizeVersion(&input); err != nil {
		return 0, err
	}
	var id int64
	err := db.QueryRowContext(ctx, "SELECT id FROM versions WHERE name = ? AND id <> ?", input.Name, input.ID).Scan(&id)
	if err == nil {
		return 0, errors.New("版本名称已存在")
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return 0, err
	}

	if input.ID == 0 {
		sortOrder, err := NextSortOrder(ctx, db, input.State, 0)
		if err != nil {
			return 0, err
		}
		result, err := db.ExecContext(ctx, "INSERT INTO versions (name, state, start_date, release_date, description, sort_order, pinned, health) VALUES (?, ?, ?, ?, ?, ?, 0, ?)",
			input.Name, input.State, input.StartDate, input.ReleaseDate, input.Description, sortOrder, input.Health)
		if err != nil {
			return 0, err
		}
		return result.LastInsertId()
	}

	var current string
	err = db.QueryRowContext(ctx, "SELECT state FROM versions WHERE id=?", input.ID).Scan(&current)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, errors.New("版本已不存在")
	}
	if err != nil {
		return 0, err
	}
	query := "UPDATE versions SET name=?, state=?, start_date=?, release_date=?, description=?, health=? WHERE id=?"
	args := []any{input.Name, input.State, input.StartDate, input.ReleaseDate, input.Description, input.Health, input.ID}
	if current != input.State {
		sortOrder, err := NextSortOrder(ctx, db, input.State, input.ID)
		if err != nil {
			return 0, err
		}
		query = "UPDATE versions SET name=?, state=?, start_date=?, release_date=?, description=?, health=?, sort_order=? WHERE id=?"
		args = []any{input.Name, input.State, input.StartDate, input.ReleaseDate, input.Description, input.Health, sortOrder, input.ID}
	}
	result, err := db.ExecContext(ctx, query, args...)
	if err != nil {
		return 0, err
	}
	if count, err := result.RowsAffected(); err != nil || count == 0 {
		return 0, errors.New("版本已不存在")
	}
	return input.ID, nil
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
		return errors.New("版本已不存在")
	}
	return err
}
