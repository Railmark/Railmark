package railmark

import (
	"context"
	"database/sql"
	"errors"
	"strings"
)

func (s *Store) Logs(ctx context.Context, id int64) ([]LogEntry, error) {
	return readRows(ctx, s.db, func(row scanner) (LogEntry, error) {
		var entry LogEntry
		err := row.Scan(&entry.ID, &entry.Kind, &entry.Text, &entry.CreatedAt)
		return entry, err
	}, "SELECT id, kind, text, created_at FROM logs WHERE requirement_id=? ORDER BY id DESC", id)
}

func (s *Store) AddNote(ctx context.Context, id int64, note string) error {
	note = strings.TrimSpace(note)
	if note == "" {
		return errors.New("请填写日志内容")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := stamp()
	result, err := tx.ExecContext(ctx, "UPDATE requirements SET updated_at=? WHERE id=?", now, id)
	if err != nil {
		return err
	}
	if count, err := result.RowsAffected(); err != nil || count == 0 {
		return errors.New("需求已不存在")
	}
	if err := writeLog(ctx, tx, id, "note", note, now); err != nil {
		return err
	}
	return tx.Commit()
}

func writeLog(ctx context.Context, tx *sql.Tx, id int64, kind, message, createdAt string) error {
	_, err := tx.ExecContext(ctx, "INSERT INTO logs (requirement_id,kind,text,created_at) VALUES (?,?,?,?)", id, kind, message, createdAt)
	return err
}
