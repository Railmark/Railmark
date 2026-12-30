package requirement

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"fmt"
	"github.com/google/uuid"
	"railmark/internal/model"
	"railmark/lib/i18n"
)

// Reserve before reading the issue. A retry after a lost reply must not fail the
// revision check or reassign the issue. Only the receipt, never prompts, is stored.
func reserveKickoff(ctx context.Context, tx *sql.Tx, in model.SaveRequirementInput, request, plan string) (func(int64) error, int64, error) {
	if request == "" && plan == "" {
		return nil, 0, nil
	}
	if uuid.Validate(request) != nil || len(plan) != 64 || in.ParentID != 0 || in.State == "canceled" || in.State == "done" {
		return nil, 0, i18n.New("开工请求无效")
	}
	key := "kickoff:v1:" + request
	raw, e := json.Marshal(in)
	if e != nil {
		return nil, 0, e
	}
	hash := fmt.Sprintf("%x", sha256.Sum256(append(raw, plan...)))
	res, e := tx.ExecContext(ctx, "INSERT OR IGNORE INTO preferences(key,value) VALUES(?,?)", key, "")
	if e != nil {
		return nil, 0, e
	}
	n, e := res.RowsAffected()
	if e != nil {
		return nil, 0, e
	}
	if n == 0 {
		var saved string
		var id int64
		e = tx.QueryRowContext(ctx, "SELECT json_extract(value,'$.hash'), json_extract(value,'$.id') FROM preferences WHERE key=?", key).Scan(&saved, &id)
		if e != nil || saved != hash || id <= 0 {
			return nil, 0, i18n.New("开工请求与已确认的方案不同")
		}
		return nil, id, nil
	}
	if in.AssigneeActorID <= 0 || in.Acceptance == "" {
		return nil, 0, i18n.New("开工请求无效")
	}
	for _, id := range []int64{in.AssigneeActorID, in.ProductActorID, in.EngineerID} {
		if id == 0 {
			continue
		}
		var active bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM local_actors WHERE id=? AND body->>'kind'='human' AND json_extract(body,'$.enabled'))`, id).Scan(&active); err != nil || !active {
			return nil, 0, i18n.New("开工成员已失效")
		}
	}
	for _, link := range in.Projects {
		var ok bool
		if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM directories WHERE id=? AND project_id=?)", link.DirectoryID, link.ProjectID).Scan(&ok); err != nil || !ok {
			return nil, 0, i18n.New("开工请求无效")
		}
	}
	if in.ID > 0 {
		var state string
		if e = tx.QueryRowContext(ctx, "SELECT state FROM requirements WHERE id=?", in.ID).Scan(&state); e != nil || state == "canceled" || state == "done" {
			return nil, 0, i18n.New("需求已冻结或不存在")
		}
	}
	return func(id int64) error {
		_, err := tx.ExecContext(ctx, "UPDATE preferences SET value=json_object('id',?,'hash',?) WHERE key=?", id, hash, key)
		return err
	}, 0, nil
}
