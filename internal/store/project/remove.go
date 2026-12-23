package project

import (
	"context"
	"database/sql"
	"fmt"
	"strings"

	"railmark/internal/store/sqlite"
	"railmark/lib/i18n"
)

// RemoveDirectory 只移除目录记录，不动磁盘；有交付在用或项目只剩这一个目录时拒绝。
func RemoveDirectory(ctx context.Context, db *sql.DB, id int64) error {
	tx, err := db.BeginTx(ctx, nil)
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
		return i18n.New("本地项目目录已不存在")
	}
	if siblings == 1 {
		return i18n.New("项目只剩这一个目录，请改为移除整个项目")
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
func RemoveProject(ctx context.Context, db *sql.DB, id int64) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var exists int
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM projects WHERE id=?", id).Scan(&exists); err != nil {
		return err
	}
	if exists == 0 {
		return i18n.New("项目已不存在")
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
	titles, err := sqlite.ReadRows(ctx, tx, func(row sqlite.Scanner) (string, error) {
		var title, version string
		err := row.Scan(&title, &version)
		return fmt.Sprintf("%s（%s）", title, version), err
	}, `SELECT DISTINCT r.title, COALESCE(v.name,'待排期') FROM deliveries d
		JOIN directories dir ON dir.id=d.directory_id
		JOIN requirements r ON r.id=d.requirement_id
		LEFT JOIN versions v ON v.id=r.version_id
		WHERE `+where+` ORDER BY v.name, r.title`, id)
	if err != nil {
		return err
	}
	if len(titles) > 0 {
		return i18n.Errorf("仍有需求在用，不能移除：%s", strings.Join(titles, "、"))
	}
	return nil
}
