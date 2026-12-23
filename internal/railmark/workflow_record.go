package railmark

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"
	"strings"

	"railmark/lib/i18n"
)

type WorkflowRecord struct {
	Locked   bool   `json:"locked"`
	Revision int64  `json:"revision"`
	Body     string `json:"body"`
}

// Empty body reads or renews a lease for its holder. Revision zero is insert-only, including legacy imports.
func (s *Store) WorkflowRecord(ctx context.Context, key string, expected int64, body, owner string) (WorkflowRecord, error) {
	var r WorkflowRecord
	var requirement any
	if suffix, ok := strings.CutPrefix(key, "req:"); ok {
		id, err := strconv.ParseInt(suffix, 10, 64)
		if err != nil || id < 1 || suffix != strconv.FormatInt(id, 10) {
			return r, i18n.New("无效需求编号")
		}
		requirement = id
	} else if !strings.HasPrefix(key, "line:") || len(key) > 1024 {
		return r, i18n.New("无效编排配置")
	}
	if body == "" && owner != "" {
		result, err := s.db.ExecContext(ctx, `UPDATE workflow_leases SET expires_at=unixepoch()+120
      WHERE record_key=? AND owner=? AND expires_at>unixepoch()`, key, owner)
		if err != nil {
			return r, err
		}
		if n, err := result.RowsAffected(); err != nil || n != 1 {
			return r, i18n.New("任务执行权已过期，请重新打开需求")
		}
		return r, nil
	}
	if body == "" {
		// A negative read revision probes metadata only, avoiding repeated copies of large logs.
		err := s.db.QueryRowContext(ctx, "SELECT revision,CASE WHEN ? < 0 THEN '' ELSE body END,coalesce(expires_at>unixepoch(),0) FROM workflow_records LEFT JOIN workflow_leases USING(record_key) WHERE record_key=?", expected, key).Scan(&r.Revision, &r.Body, &r.Locked)
		if errors.Is(err, sql.ErrNoRows) {
			return r, nil
		}
		return r, err
	}
	if expected < 0 || len(body) > 32<<20 || !json.Valid([]byte(body)) || body[0] != '{' {
		return r, i18n.New("编排记录无效或超过 32 MiB")
	}
	var result sql.Result
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return r, err
	}
	defer tx.Rollback()
	if expected == 0 {
		result, err = tx.ExecContext(ctx, "INSERT INTO workflow_records VALUES(?,?,1,?) ON CONFLICT DO NOTHING", key, requirement, body)
	} else {
		result, err = tx.ExecContext(ctx, "UPDATE workflow_records SET body=?,revision=revision+1 WHERE record_key=? AND revision=?", body, key, expected)
	}
	if err != nil {
		return r, err
	}
	n, err := result.RowsAffected()
	if err != nil || n != 1 {
		return r, i18n.New("其他窗口已修改编排，请重新打开需求")
	}
	// The revision write above acquires the SQLite writer lock. Check ownership
	// in the same transaction, including normal edits from a freshly opened window.
	var holder string
	err = tx.QueryRowContext(ctx, `SELECT owner FROM workflow_leases WHERE record_key=? AND expires_at>unixepoch()`, key).Scan(&holder)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return r, err
	}
	if holder != "" && holder != owner {
		return r, i18n.New("其他窗口正在执行此任务")
	}
	if owner != "" {
		var state struct{ Job struct{ ID, Status string } }
		if json.Unmarshal([]byte(body), &state) != nil {
			return r, i18n.New("任务记录无效")
		}
		job := state.Job
		if job.Status == "queued" && holder == "" && job.ID == owner {
			_, err = tx.ExecContext(ctx, `INSERT OR REPLACE INTO workflow_leases VALUES(?,?,unixepoch()+120)`, key, owner)
		} else if holder != owner || (job.ID != "" && job.ID != owner) {
			return r, i18n.New("任务执行权已过期，请重新打开需求")
		} else if job.Status == "running" && job.ID == owner {
			_, err = tx.ExecContext(ctx, `UPDATE workflow_leases SET expires_at=unixepoch()+120 WHERE record_key=?`, key)
		} else if job.Status == "" || job.Status == "interrupted" {
			_, err = tx.ExecContext(ctx, `DELETE FROM workflow_leases WHERE record_key=?`, key)
		} else {
			return r, i18n.New("任务状态无效")
		}
		if err != nil {
			return r, err
		}
	}
	return WorkflowRecord{Revision: expected + 1}, tx.Commit()
}
