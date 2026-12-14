package version

import (
	"context"
	"database/sql"
	"errors"

	"railmark/internal/model"
	"railmark/internal/store/workspace"
)

var versionHealthLabels = map[string]string{
	"on_track":  "正常",
	"at_risk":   "有风险",
	"off_track": "延期",
}

func NormalizeHealth(health string) (string, error) {
	if health == "" {
		return "on_track", nil
	}
	if versionHealthLabels[health] == "" {
		return "", errors.New("请选择有效的版本健康度")
	}
	return health, nil
}

func UpdateHealth(ctx context.Context, db *sql.DB, id int64, health string) (model.Workspace, error) {
	health, err := NormalizeHealth(health)
	if err != nil {
		return model.Workspace{}, err
	}
	result, err := db.ExecContext(ctx, "UPDATE versions SET health=? WHERE id=?", health, id)
	if err != nil {
		return model.Workspace{}, err
	}
	if count, err := result.RowsAffected(); err != nil || count == 0 {
		return model.Workspace{}, errors.New("版本已不存在")
	}
	return workspace.ReadFromDB(ctx, db)
}
