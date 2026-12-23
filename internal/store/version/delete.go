package version

import (
	"context"
	"database/sql"
	"errors"

	"railmark/internal/model"
	"railmark/internal/store/workspace"
	"railmark/lib/i18n"
)

func Delete(ctx context.Context, db *sql.DB, id int64, name string, requirementCount int, expectedRevision int64) (model.Workspace, error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return model.Workspace{}, err
	}
	defer tx.Rollback()

	var count int
	var rev int64
	err = tx.QueryRowContext(ctx, `SELECT COUNT(requirements.id), versions.revision
		FROM versions LEFT JOIN requirements ON requirements.version_id=versions.id
		WHERE versions.id=? AND versions.name=? GROUP BY versions.id`, id, name).Scan(&count, &rev)
	if errors.Is(err, sql.ErrNoRows) {
		return model.Workspace{}, i18n.New("版本已不存在或已重命名，请重新选择")
	}
	if err != nil {
		return model.Workspace{}, err
	}
	if expectedRevision <= 0 || rev != expectedRevision {
		return model.Workspace{}, i18n.New("版本修订冲突，请刷新后核对")
	}
	if count != requirementCount {
		return model.Workspace{}, i18n.New("关联需求数量已变化，请核对后重新确认")
	}

	if count > 0 {
		return model.Workspace{}, i18n.New("非空版本不能删除，请先移走需求")
	}
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM versions WHERE id=? AND state='open'
 AND NOT EXISTS(SELECT 1 FROM version_assignments WHERE version_id=versions.id)
 AND NOT EXISTS(SELECT 1 FROM business_line_versions WHERE version_id=versions.id)`, id).Scan(&count); err != nil || count != 1 {
		return model.Workspace{}, i18n.New("请先重新打开版本并移除计划与安排")
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM versions WHERE id=?", id); err != nil {
		return model.Workspace{}, err
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM preferences WHERE key='last_version' AND value=?", id); err != nil {
		return model.Workspace{}, err
	}

	data, err := workspace.Read(ctx, tx)
	if err != nil {
		return model.Workspace{}, err
	}
	return data, tx.Commit()
}
