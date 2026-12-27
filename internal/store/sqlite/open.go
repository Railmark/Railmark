package sqlite

import (
	"context"
	"database/sql"
	_ "embed"

	_ "modernc.org/sqlite"

	"railmark/lib/i18n"
)

//go:embed schema.sql
var SchemaSQL string

//go:embed collab.sql
var collabSQL string

type Queryer interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

type Scanner interface {
	Scan(...any) error
}

func Open(path string) (*sql.DB, error) {
	return OpenRegistered(path, "", 0)
}

func OpenRegistered(path, key string, id int64) (*sql.DB, error) {
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if key != "" {
		var match int
		err = db.QueryRow("SELECT count(*) FROM desktop_space WHERE space_key=? AND team_id=?", key, id).Scan(&match)
		if err != nil || match != 1 {
			db.Close()
			if err != nil {
				return nil, i18n.Errorf("无法校验工作区身份：%w", err)
			}
			return nil, i18n.Errorf("数据库与工作区登记身份不符")
		}
	}

	for _, pragma := range []string{"PRAGMA busy_timeout = 4000", "PRAGMA journal_mode = WAL"} {
		if _, err := db.Exec(pragma); err != nil {
			db.Close()
			return nil, i18n.Errorf("初始化本地数据库：%w", err)
		}
	}
	if err := migrateRequirementTableConstraint(db); err != nil {
		db.Close()
		return nil, i18n.Errorf("迁移需求表：%w", err)
	}
	if err := migrateDualSyncConstraints(db); err != nil {
		db.Close()
		return nil, i18n.Errorf("升级双端枚举约束：%w", err)
	}
	if err := expandRequirementConstraints(db); err != nil {
		db.Close()
		return nil, err
	}
	if _, err := db.Exec("PRAGMA foreign_keys = ON"); err != nil {
		db.Close()
		return nil, i18n.Errorf("初始化本地数据库：%w", err)
	}

	tx, err := db.Begin()
	if err != nil {
		db.Close()
		return nil, err
	}
	if _, err := tx.Exec(SchemaSQL); err != nil {
		tx.Rollback()
		db.Close()
		return nil, i18n.Errorf("创建数据库表：%w", err)
	}
	if _, err := tx.Exec(collabSQL); err != nil {
		tx.Rollback()
		db.Close()
		return nil, err
	}
	if err := migrateRequirementSchema(tx); err != nil {
		tx.Rollback()
		db.Close()
		return nil, i18n.Errorf("升级需求表：%w", err)
	}
	if err := migrateRequirementDualSyncColumns(tx); err != nil {
		tx.Rollback()
		db.Close()
		return nil, i18n.Errorf("升级需求协同字段：%w", err)
	}
	if err := migrateVersionSchema(tx); err != nil {
		tx.Rollback()
		db.Close()
		return nil, i18n.Errorf("升级版本表：%w", err)
	}
	if err := migrateVersionHealth(tx); err != nil {
		tx.Rollback()
		db.Close()
		return nil, i18n.Errorf("升级版本健康度：%w", err)
	}
	if err := migrateProjectSchema(tx); err != nil {
		tx.Rollback()
		db.Close()
		return nil, i18n.Errorf("升级项目表：%w", err)
	}
	if err := migratePlanning(tx); err != nil {
		tx.Rollback()
		db.Close()
		return nil, i18n.Errorf("迁移规划：%w", err)
	}
	if err := tx.Commit(); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func ReadRows[T any](ctx context.Context, db Queryer, scan func(Scanner) (T, error), query string, args ...any) ([]T, error) {
	rows, err := db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	values := []T{}
	for rows.Next() {
		value, err := scan(rows)
		if err != nil {
			return nil, err
		}
		values = append(values, value)
	}
	return values, rows.Err()
}
