package version

import (
	"context"
	"database/sql"
	"errors"

	"railmark/internal/model"
	"railmark/internal/store/workspace"
	"railmark/lib/i18n"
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
		return "", i18n.New("请选择有效的版本健康度")
	}
	return health, nil
}

func UpdateHealth(ctx context.Context, db *sql.DB, id int64, health string, expectedRevision int64) (model.Workspace, error) {
	health, err := NormalizeHealth(health)
	if err != nil {
		return model.Workspace{}, err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return model.Workspace{}, err
	}
	defer tx.Rollback()

	var state string
	var rev int64
	err = tx.QueryRowContext(ctx, "SELECT state, revision FROM versions WHERE id=?", id).Scan(&state, &rev)
	if errors.Is(err, sql.ErrNoRows) {
		return model.Workspace{}, i18n.New("版本已不存在")
	}
	if err != nil {
		return model.Workspace{}, err
	}
	if state == "released" {
		return model.Workspace{}, i18n.New("已发布版本请先重新打开")
	}
	if expectedRevision <= 0 || rev != expectedRevision {
		return model.Workspace{}, i18n.New("版本修订冲突，请刷新后核对")
	}
	if _, err := tx.ExecContext(ctx, "UPDATE versions SET health=? WHERE id=?", health, id); err != nil {
		return model.Workspace{}, err
	}
	data, err := workspace.Read(ctx, tx)
	if err != nil {
		return model.Workspace{}, err
	}
	return data, tx.Commit()
}
