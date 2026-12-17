package requirement

import (
	"context"
	"database/sql"
	"errors"
)

// Delete 删除需求及其日志和交付记录；计数和确认时不一致就拒绝，避免删掉用户没看到的记录。
func Delete(ctx context.Context, db *sql.DB, id int64, logCount, deliveryCount int) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var blocked bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM requirements WHERE parent_id=?1)
 OR EXISTS(SELECT 1 FROM requirements r JOIN versions v ON r.version_id=v.id WHERE r.id=?1 AND v.state='released')`, id).Scan(&blocked); err != nil {
		return err
	}
	if blocked {
		return errors.New("请先处理子任务或重新打开版本")
	}
	var logs, deliveries int
	err = tx.QueryRowContext(ctx, `SELECT
		(SELECT COUNT(*) FROM logs WHERE requirement_id=requirements.id),
		(SELECT COUNT(*) FROM deliveries WHERE requirement_id=requirements.id)
		FROM requirements WHERE id=?`, id).Scan(&logs, &deliveries)
	if errors.Is(err, sql.ErrNoRows) {
		return errors.New("需求已不存在")
	}
	if err != nil {
		return err
	}
	if logs != logCount || deliveries != deliveryCount {
		return errors.New("日志或交付记录数量已变化，请核对后重新确认")
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM requirements WHERE id=?", id); err != nil {
		return err
	}
	return tx.Commit()
}
