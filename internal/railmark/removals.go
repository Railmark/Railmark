package railmark

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
)

// DeleteRequirement 删除需求及其日志和交付记录；计数和确认时不一致就拒绝，避免删掉用户没看到的记录。
func (s *Store) DeleteRequirement(ctx context.Context, id int64, logCount, deliveryCount int) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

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

// RemoveDirectory 只移除目录记录，不动磁盘；有交付在用或项目只剩这一个目录时拒绝。
func (s *Store) RemoveDirectory(ctx context.Context, id int64) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var siblings int
	err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM directories
		WHERE project_id=(SELECT project_id FROM directories WHERE id=?)`, id).Scan(&siblings)
	if err != nil {
		return err
	}
	if siblings == 0 {
		return errors.New("本地项目目录已不存在")
	}
	if siblings == 1 {
		return errors.New("项目只剩这一个目录，请改为移除整个项目")
	}
	if err := checkDirectoryUsage(ctx, tx, "d.directory_id=?", id); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM directories WHERE id=?", id); err != nil {
		return err
	}
	return tx.Commit()
}

// RemoveProject 移除项目及其目录记录，不动磁盘；任一目录有交付在用时拒绝。
func (s *Store) RemoveProject(ctx context.Context, id int64) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var exists int
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM projects WHERE id=?", id).Scan(&exists); err != nil {
		return err
	}
	if exists == 0 {
		return errors.New("项目已不存在")
	}
	if err := checkDirectoryUsage(ctx, tx, "dir.project_id=?", id); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM directories WHERE project_id=?", id); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM projects WHERE id=?", id); err != nil {
		return err
	}
	return tx.Commit()
}

func checkDirectoryUsage(ctx context.Context, tx *sql.Tx, where string, id int64) error {
	titles, err := readRows(ctx, tx, func(row scanner) (string, error) {
		var title, version string
		err := row.Scan(&title, &version)
		return fmt.Sprintf("%s（%s）", title, version), err
	}, `SELECT DISTINCT r.title, v.name FROM deliveries d
		JOIN directories dir ON dir.id=d.directory_id
		JOIN requirements r ON r.id=d.requirement_id
		JOIN versions v ON v.id=r.version_id
		WHERE `+where+` ORDER BY v.name, r.title`, id)
	if err != nil {
		return err
	}
	if len(titles) > 0 {
		return fmt.Errorf("仍有需求在用，不能移除：%s", strings.Join(titles, "、"))
	}
	return nil
}
