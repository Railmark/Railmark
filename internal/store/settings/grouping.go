package settings

import (
	"context"
	"database/sql"
)

func SetProjectGrouping(ctx context.Context, db *sql.DB, enabled bool) error {
	_, err := db.ExecContext(ctx, `INSERT INTO preferences (key, value)
		VALUES ('project_grouping', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, enabled)
	return err
}
