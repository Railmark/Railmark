package requirement

import (
	"context"
	"database/sql"
	"errors"
	"railmark/internal/model"
	"time"
)

func preparePlanning(ctx context.Context, tx *sql.Tx, in *model.SaveRequirementInput, old model.Requirement) error {
	if old.ID != 0 && (in.Revision <= 0 || in.Revision != old.Revision) {
		return errors.New("需求修订冲突，请刷新后核对")
	}
	if old.ID != 0 && (old.EngineerID != in.EngineerID || old.ProductActorID != in.ProductActorID) {
		var pending bool
		if err := tx.QueryRowContext(ctx, `SELECT coalesce((SELECT body->>'status' NOT IN ('canceled','continued') FROM planning_events WHERE requirement_id=? ORDER BY id DESC LIMIT 1),0)`, old.ID).Scan(&pending); err != nil {
			return err
		}
		if pending {
			return errors.New("请从待确认事项转交")
		}
	}
	if in.PlannedDate != "" {
		if _, err := time.Parse(time.DateOnly, in.PlannedDate); err != nil {
			return err
		}
	} else {
		in.PlannedStartTime = ""
		in.PlannedEndTime = ""
	}
	if in.PlannedStartTime != "" {
		if _, err := time.Parse("15:04", in.PlannedStartTime); err != nil {
			return err
		}
	}
	if in.PlannedEndTime != "" {
		if _, err := time.Parse("15:04", in.PlannedEndTime); err != nil {
			return err
		}
		if in.PlannedStartTime == "" || in.PlannedEndTime <= in.PlannedStartTime {
			return errors.New("计划时段无效")
		}
	}
	if in.BusinessLineID == 0 && in.Direction != "" {
		if _, err := tx.ExecContext(ctx, "INSERT OR IGNORE INTO business_lines(name) VALUES(?)", in.Direction); err != nil {
			return err
		}
		if err := tx.QueryRowContext(ctx, "SELECT id FROM business_lines WHERE name=?", in.Direction).Scan(&in.BusinessLineID); err != nil {
			return err
		}
	}
	if in.BusinessLineID > 0 {
		var archived string
		if err := tx.QueryRowContext(ctx, "SELECT name,archived_at FROM business_lines WHERE id=?", in.BusinessLineID).Scan(&in.Direction, &archived); err != nil {
			return err
		}
		if archived != "" && old.BusinessLineID != in.BusinessLineID {
			return errors.New("业务线已归档")
		}
		if in.VersionID > 0 && in.ParentID == 0 {
			if _, err := tx.ExecContext(ctx, "INSERT OR IGNORE INTO business_line_versions(business_line_id,version_id) VALUES(?,?)", in.BusinessLineID, in.VersionID); err != nil {
				return err
			}
		}
	}
	oldIDs := []int64{old.AssigneeActorID, old.EngineerID, old.ProductActorID}
	for pos, id := range []int64{in.AssigneeActorID, in.EngineerID, in.ProductActorID} {
		if id == 0 || id == oldIDs[pos] {
			continue
		}
		var kind string
		if err := tx.QueryRowContext(ctx, "SELECT json_extract(body,'$.kind') FROM local_actors WHERE id=? AND json_extract(body,'$.enabled')", id).Scan(&kind); err != nil {
			return errors.New("成员不可用")
		}
		if kind != "human" && pos > 0 {
			return errors.New("需指定人类成员")
		}
	}
	return nil
}
