package railmark

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"reflect"
)

const liveSource = `select json_object('title',p.title,'implementation',p.implementation,'scope',p.scope,'acceptance',p.acceptance,
 'children',json((select json_group_array(json_object('id',id,'title',title,'implementation',implementation,
 'scope',scope,'acceptance',acceptance) order by id) from requirements where parent_id=p.id))),
 coalesce(v.state,'open'),p.state
 from requirements p left join versions v on v.id=p.version_id where p.id=? and p.parent_id is null`

type planningEvent struct {
	ProductActorID, EngineerID             int64
	Questions                              []map[string]any
	Summary                                string
	RequirementID                          int64
	Action, Status, Snapshot, ResumeStatus string
	Revision                               int64
}

func sameSource(left, right string) bool {
	var a, b map[string]any
	return json.Unmarshal([]byte(left), &a) == nil && a != nil && json.Unmarshal([]byte(right), &b) == nil && reflect.DeepEqual(a, b)
}

// Check both the submitted event and its persisted predecessor in the same transaction.
// The workspace revision alone cannot detect a freshly reloaded yet outdated submission.
func validateHandoffs(ctx context.Context, tx *sql.Tx, body string) error {
	var delta struct{ Events []planningEvent }
	if err := json.Unmarshal([]byte(body), &delta); err != nil {
		return err
	}
	seen := make(map[int64]bool)
	for _, e := range delta.Events {
		if seen[e.RequirementID] {
			return errors.New("同一需求重复提交")
		}
		seen[e.RequirementID] = true
		var source, version, state string
		if err := tx.QueryRowContext(ctx, liveSource, e.RequirementID).Scan(&source, &version, &state); err != nil {
			return err
		}
		if version == "released" || state == "canceled" {
			return errors.New("已发布或已取消，无法修改交接")
		}
		var raw string
		var prev planningEvent
		err := tx.QueryRowContext(ctx, "select body from planning_events where requirement_id=? order by id desc limit 1", e.RequirementID).Scan(&raw)
		if err == nil {
			if err = json.Unmarshal([]byte(raw), &prev); err != nil {
				return err
			}
		} else if err != sql.ErrNoRows {
			return err
		}
		active := prev.Revision > 0 && prev.Status != "continued" && prev.Status != "canceled"
		valid := sameSource(source, prev.Snapshot)
		if e.Action == "submit" {
			if e.Status != "product" || e.Revision != prev.Revision+1 || (active && prev.Status != "returned" && valid) {
				return errors.New("确认修订冲突")
			}
			if !sameSource(source, e.Snapshot) {
				return errors.New("标题、拆分、交付范围或验收条件已变更")
			}
			continue
		}
		if !active || e.Revision != prev.Revision {
			return errors.New("确认修订冲突")
		}
		if e.Action != "transfer" && (e.ProductActorID != prev.ProductActorID || e.EngineerID != prev.EngineerID) {
			return errors.New("交接成员已变化，请先转交")
		}
		if (e.Action == "transfer" || e.Action == "continue") && (e.Summary != prev.Summary || !reflect.DeepEqual(e.Questions, prev.Questions)) {
			return errors.New("转交或接收不能改写原始问题和结论")
		}
		if e.Action == "transfer" {
			stage := prev.Status
			if stage == "transfer" {
				stage = prev.ResumeStatus
				if stage == "" {
					stage = "returned"
				}
			}
			if e.Snapshot != prev.Snapshot || (e.Status != "transfer" && e.Status != stage) ||
				(e.Status == "transfer" && e.ResumeStatus != "" && e.ResumeStatus != stage) {
				return errors.New("转交不能改变签署依据或确认状态")
			}
			continue
		}
		if !valid || !sameSource(source, e.Snapshot) {
			return errors.New("标题、拆分、交付范围或验收条件已变更，请研发核对并重新提交")
		}
		if e.Action == "continue" && prev.Status == "confirmed" && e.Status == "continued" {
			continue
		}
		next := map[string]string{"draft": "product", "return": "returned", "confirm": "confirmed"}
		if prev.Status != "product" || e.Status == "" || next[e.Action] != e.Status {
			return errors.New("交接状态冲突")
		}
	}
	return nil
}

// Check the roster after the transaction's profile changes. Missing roles are
// allowed only for a pending transfer, never for a signature or continuation.
func validateRecipients(ctx context.Context, tx *sql.Tx, body string) error {
	const invalid = `select exists(
 select 1 from json_each(?1,'$.events') e,
 json_each(json_array(e.value->>'productActorId',e.value->>'engineerId')) role
 where not (e.value->>'status'='transfer' and coalesce(role.value,0)=0)
 and not exists(select 1 from local_actors where id=role.value and body->>'enabled'=1 and body->>'kind'='human')
 )`
	var bad bool
	if err := tx.QueryRowContext(ctx, invalid, body).Scan(&bad); err != nil {
		return err
	}
	if bad {
		return errors.New("交接成员已失效，请先转交")
	}
	return nil
}
