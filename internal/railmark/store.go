package railmark

import (
	"context"
	"database/sql"
	_ "embed"
	"fmt"
	"sync"
	"time"

	_ "modernc.org/sqlite"
)

//go:embed schema.sql
var schema string

type Store struct {
	db        *sql.DB
	gitWrites sync.Map
}

func Open(path string) (*Store, error) {
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)

	for _, pragma := range []string{"PRAGMA busy_timeout = 4000", "PRAGMA journal_mode = WAL"} {
		if _, err := db.Exec(pragma); err != nil {
			db.Close()
			return nil, fmt.Errorf("初始化本地数据库：%w", err)
		}
	}
	if err := migrateRequirementTableConstraint(db); err != nil {
		db.Close()
		return nil, fmt.Errorf("迁移需求表：%w", err)
	}
	if _, err := db.Exec("PRAGMA foreign_keys = ON"); err != nil {
		db.Close()
		return nil, fmt.Errorf("初始化本地数据库：%w", err)
	}

	tx, err := db.Begin()
	if err != nil {
		db.Close()
		return nil, err
	}
	if _, err := tx.Exec(schema); err != nil {
		tx.Rollback()
		db.Close()
		return nil, fmt.Errorf("创建数据库表：%w", err)
	}
	if err := migrateRequirementSchema(tx); err != nil {
		tx.Rollback()
		db.Close()
		return nil, fmt.Errorf("升级需求表：%w", err)
	}
	if err := migrateVersionSchema(tx); err != nil {
		tx.Rollback()
		db.Close()
		return nil, fmt.Errorf("升级版本表：%w", err)
	}
	if err := migrateVersionHealth(tx); err != nil {
		tx.Rollback()
		db.Close()
		return nil, fmt.Errorf("升级版本健康度：%w", err)
	}
	if err := migrateProjectSchema(tx); err != nil {
		tx.Rollback()
		db.Close()
		return nil, fmt.Errorf("升级项目表：%w", err)
	}
	if err := tx.Commit(); err != nil {
		db.Close()
		return nil, err
	}
	return &Store{db: db}, nil
}

func (s *Store) Close() error {
	return s.db.Close()
}

type queryer interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

type scanner interface {
	Scan(...any) error
}

func readRows[T any](ctx context.Context, db queryer, scan func(scanner) (T, error), query string, args ...any) ([]T, error) {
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

func stamp() string {
	return time.Now().UTC().Format("2006-01-02T15:04:05.000000000Z")
}
