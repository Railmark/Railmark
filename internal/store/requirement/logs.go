package requirement

import (
	"context"
	"database/sql"
	"strings"

	"railmark/internal/model"
	"railmark/internal/store/sqlite"
	"railmark/lib/i18n"
)

func Logs(ctx context.Context, db *sql.DB, id int64) ([]model.LogEntry, error) {
	return sqlite.ReadRows(ctx, db, func(row sqlite.Scanner) (model.LogEntry, error) {
		var entry model.LogEntry
		err := row.Scan(&entry.ID, &entry.Kind, &entry.Text, &entry.CreatedAt)
		return entry, err
	}, "SELECT id, kind, text, created_at FROM logs WHERE requirement_id=? ORDER BY id DESC", id)
}

func AddNote(ctx context.Context, db *sql.DB, id int64, note string) error {
	note = strings.TrimSpace(note)
	if note == "" {
		return i18n.New("请填写日志内容")
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := model.Stamp()
	result, err := tx.ExecContext(ctx, "UPDATE requirements SET updated_at=? WHERE id=?", now, id)
	if err != nil {
		return err
	}
	if count, err := result.RowsAffected(); err != nil || count == 0 {
		return i18n.New("需求已不存在")
	}
	if err := WriteLog(ctx, tx, id, "note", note, now); err != nil {
		return err
	}
	return tx.Commit()
}

func WriteLog(ctx context.Context, tx *sql.Tx, id int64, kind, message, createdAt string) error {
	_, err := tx.ExecContext(ctx, "INSERT INTO logs (requirement_id,kind,text,created_at) VALUES (?,?,?,?)", id, kind, message, createdAt)
	return err
}
