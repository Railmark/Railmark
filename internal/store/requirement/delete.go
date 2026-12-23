package requirement

import (
	"context"
	"database/sql"
	"errors"

	"railmark/lib/i18n"
)

// Delete 删除需求及其日志和交付记录；修订或计数和确认时不一致就拒绝，避免删掉用户没看到的记录。
func Delete(ctx context.Context, db *sql.DB, id int64, logCount, deliveryCount int, expectedRevision int64) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var blocked, hasHandoff, hasComments bool
	if err := tx.QueryRowContext(ctx, `SELECT
		EXISTS(SELECT 1 FROM requirements WHERE parent_id=?1)
		OR EXISTS(SELECT 1 FROM requirements r JOIN versions v ON r.version_id=v.id WHERE r.id=?1 AND v.state='released'),
		EXISTS(SELECT 1 FROM planning_events WHERE requirement_id=?1),
		EXISTS(SELECT 1 FROM requirement_comments WHERE requirement_id=?1)`, id).Scan(&blocked, &hasHandoff, &hasComments); err != nil {
		return err
	}
	if blocked {
		return i18n.New("请先处理子任务或重新打开版本")
	}
	if hasHandoff {
		return i18n.New("有交接历史，请改为取消需求")
	}
	if hasComments {
		return i18n.New("有评论记录，请改为取消需求")
	}
	var logs, deliveries int
	var rev int64
	err = tx.QueryRowContext(ctx, `SELECT revision,
		(SELECT COUNT(*) FROM logs WHERE requirement_id=requirements.id),
		(SELECT COUNT(*) FROM deliveries WHERE requirement_id=requirements.id)
		FROM requirements WHERE id=?`, id).Scan(&rev, &logs, &deliveries)
	if errors.Is(err, sql.ErrNoRows) {
		return i18n.New("需求已不存在")
	}
	if err != nil {
		return err
	}
	if expectedRevision <= 0 || rev != expectedRevision {
		return i18n.New("需求修订冲突，请刷新后核对")
	}
	if logs != logCount || deliveries != deliveryCount {
		return i18n.New("日志或交付记录数量已变化，请核对后重新确认")
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM requirements WHERE id=?", id); err != nil {
		return err
	}
	return tx.Commit()
}
