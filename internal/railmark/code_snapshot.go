package railmark

import (
	"context"
	"database/sql"
	"encoding/json"
	"reflect"
	"strings"

	"railmark/internal/automation/evidence"
	"railmark/internal/store/requirement"
	"railmark/lib/i18n"
)

type CodeSnapshot struct {
	VersionState  string
	HandoffStatus string
	History       []evidence.Transition
	Requirement   Requirement
	Delivery      Delivery
	Items         []evidence.Item
	Snapshot      string
}

type question struct {
	ID, Question, Impact, Suggestion, Clause string
	Required, NeedsRevision                  bool
	Revision, AnswerActorID                  int64
	Answer, AnswerState                      string
	Sources                                  []evidence.Citation
}

type record struct {
	RequirementID, Revision, ProductActorID, ActorID  int64
	Local                                             bool
	Action, Status, ResumeStatus, Snapshot, CreatedAt string
	Questions                                         []question
	eventID                                           int64
}

// Target, immutable submission, signature and live citations share one read snapshot.
func (s *Store) CodeSnapshot(ctx context.Context, team int64, key string, id, directory int64, group, branch string) (CodeSnapshot, error) {
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return CodeSnapshot{}, err
	}
	defer tx.Rollback()
	if err := verifyDesktopSpace(ctx, tx, team, key); err != nil {
		return CodeSnapshot{}, err
	}
	r, d, err := requirement.ReadAutomationTarget(ctx, tx, id, directory, group, branch)
	if err != nil {
		return CodeSnapshot{}, err
	}
	snap, err := readSnapshotBase(ctx, tx, r, id)
	if err != nil {
		return CodeSnapshot{}, err
	}
	snap.Delivery = d
	return snap, tx.Commit()
}

func verifyDesktopSpace(ctx context.Context, tx *sql.Tx, team int64, key string) error {
	var match int
	if tx.QueryRowContext(ctx, "select count(*) from desktop_space where space_key=? and team_id=?", key, team).Scan(&match) != nil || match != 1 {
		return i18n.New("本地空间身份无法核对")
	}
	return nil
}

func readSnapshotBase(ctx context.Context, tx *sql.Tx, r Requirement, id int64) (CodeSnapshot, error) {
	root := r.ID
	if r.ParentID != 0 {
		root = r.ParentID
	}
	var source, version, state string
	if err := tx.QueryRowContext(ctx, liveSource, root).Scan(&source, &version, &state); err != nil {
		return CodeSnapshot{}, err
	}
	if r.State == "canceled" || state == "canceled" {
		return CodeSnapshot{}, i18n.New("需求已取消")
	}
	items, err := readItems(ctx, tx, root, id, source)
	if err != nil {
		return CodeSnapshot{}, err
	}
	var handoffStatus string
	if err := tx.QueryRowContext(ctx, "select coalesce((select body->>'status' from planning_events where requirement_id=? order by id desc limit 1),'')", root).Scan(&handoffStatus); err != nil {
		return CodeSnapshot{}, err
	}
	history, err := transitions(ctx, tx, root)
	if err != nil {
		return CodeSnapshot{}, err
	}
	return CodeSnapshot{VersionState: version, HandoffStatus: handoffStatus, Requirement: r, Items: items, Snapshot: source, History: history}, nil
}

func readItems(ctx context.Context, tx *sql.Tx, root, id int64, source string) ([]evidence.Item, error) {
	// A fresh submission replaces the entire prior round. Never reuse previousAnswer.
	rows, err := tx.QueryContext(ctx, `select id,body from planning_events where requirement_id=?1 and id>=
 (select max(id) from planning_events where requirement_id=?1 and body->>'action'='submit') order by id`, root)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var submit, confirm, last record
	for rows.Next() {
		var raw string
		var e record
		if err = rows.Scan(&e.eventID, &raw); err != nil {
			return nil, err
		}
		if json.Unmarshal([]byte(raw), &e) != nil || e.RequirementID != root || e.Revision < 1 {
			return []evidence.Item{{RequirementID: root, State: evidence.Review, Source: "交接依据不完整"}}, nil
		}
		switch e.Action {
		case "submit":
			submit = e
		case "confirm":
			confirm = e
		}
		last = e
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if last.eventID == 0 || last.Status == "canceled" {
		return nil, nil
	}
	stage := last.Status
	if stage == "transfer" {
		stage = last.ResumeStatus
	}
	signed := (stage == "confirmed" || stage == "continued") && confirm.Action == "confirm" &&
		confirm.Local && confirm.Status == "confirmed" && confirm.ActorID > 0 && confirm.ActorID == confirm.ProductActorID &&
		confirm.Revision == submit.Revision && last.Revision == confirm.Revision &&
		sameSource(submit.Snapshot, confirm.Snapshot) && sameSource(last.Snapshot, confirm.Snapshot) &&
		reflect.DeepEqual(confirm.Questions, last.Questions)
	current := sameSource(source, submit.Snapshot)
	added := scopeAddition(submit.Snapshot, source)
	originals := map[string]question{}
	counts := map[string]int{}
	for _, q := range submit.Questions {
		originals[q.ID] = q
		counts[q.ID]++
	}
	for _, q := range last.Questions {
		counts[q.ID]++
	}
	var out []evidence.Item
	seen := map[string]bool{}
	for _, q := range last.Questions {
		if seen[q.ID] {
			continue
		}
		seen[q.ID] = true
		item := evidence.Item{RequirementID: root, Round: last.Revision, Revision: q.Revision, ID: q.ID, Question: q.Question, Scope: q.Impact,
			State: evidence.Review, EventID: last.eventID, Required: q.Required}
		original := originals[q.ID]
		valid := counts[q.ID] == 2 && strings.TrimSpace(q.ID) != "" && q.Revision > 0 && strings.TrimSpace(q.Question) != "" &&
			original.same(q) && strings.TrimSpace(q.Impact) != "" && original.AnswerState != "confirmed"
		allowed, err := visible(ctx, tx, root, id, q.Sources)
		if err != nil {
			return nil, err
		}
		switch {
		case !allowed:
			item.Source = "引用不可用或不属于当前交付"
			item.Question = ""
			item.Scope = ""
		case !valid:
			item.Source = "问题修订或适用范围待核对"
		case !current && !(added != "" && q.Impact == oldScope(submit.Snapshot)):
			item.Source = "签署依据已变更"
		case signed && q.AnswerState == "confirmed" && q.AnswerActorID == confirm.ActorID && !q.NeedsRevision && strings.TrimSpace(q.Answer) != "":
			item.State = evidence.Valid
			item.Answer = q.Answer
			item.EventID = confirm.eventID
			item.Signer = confirm.ActorID
			item.Source = "本地记录，未经账号认证"
			item.At = confirm.CreatedAt
			item.References = q.Sources
			if !current {
				item.Source += "，仅限原范围，新增范围待确认"
			}
		case current && (stage == "product" || stage == "returned"):
			item.State = evidence.Pending
			item.Source = stage
		default:
			item.Source = "无可核实签署"
		}
		out = append(out, item)
	}
	if added != "" {
		out = append(out, evidence.Item{RequirementID: root, Round: last.Revision, Scope: added, State: evidence.Pending, Source: "新增范围未确认", Required: true})
	}
	evidence.Related(out)
	return out, nil
}

func (q question) same(o question) bool {
	return q.Question == o.Question && q.Revision == o.Revision && q.Impact == o.Impact && q.Required == o.Required &&
		q.Suggestion == o.Suggestion && q.Clause == o.Clause && reflect.DeepEqual(q.Sources, o.Sources)
}

func visible(ctx context.Context, tx *sql.Tx, root, id int64, refs []evidence.Citation) (bool, error) {
	related := id == root
	for _, ref := range refs {
		var ok bool
		err := tx.QueryRowContext(ctx, `select exists(select 1 from requirement_comments c join requirements r on c.requirement_id=r.id
 where c.id=? and r.id=? and coalesce(r.parent_id,r.id)=? and r.state<>'canceled')`, ref.CommentID, ref.RequirementID, root).Scan(&ok)
		if err != nil || !ok {
			return false, err
		}
		related = related || ref.RequirementID == id
	}
	return related, nil
}

func oldScope(snapshot string) string {
	var v struct{ Scope string }
	_ = json.Unmarshal([]byte(snapshot), &v)
	return v.Scope
}

// Only a strict, delimited extension of the original scope with every other
// signed field unchanged can preserve the original, explicitly scoped fact.
func scopeAddition(before, after string) string {
	var a, b map[string]any
	if json.Unmarshal([]byte(before), &a) != nil || json.Unmarshal([]byte(after), &b) != nil || a == nil || b == nil {
		return ""
	}
	old, ok := a["scope"].(string)
	next, _ := b["scope"].(string)
	if !ok || old == "" || !strings.HasPrefix(next, old) {
		return ""
	}
	b["scope"] = old
	if !reflect.DeepEqual(a, b) {
		return ""
	}
	for _, sep := range []string{"、", "，", ",", "\n"} {
		if tail, ok := strings.CutPrefix(next, old+sep); ok {
			return strings.TrimSpace(tail)
		}
	}
	return ""
}

func (s *Store) CodeTargetRetired(ctx context.Context, id int64) (bool, error) {
	var retired bool
	err := s.db.QueryRowContext(ctx, `select not exists(select 1 from requirements r join requirements p on p.id=coalesce(r.parent_id,r.id)
 where r.id=? and r.state<>'canceled' and p.state<>'canceled')`, id).Scan(&retired)
	return retired, err
}

// Keep only opaque transition metadata for prior rounds. No drafts, answers,
// reasons, suggestions or actor names can be resurrected through this path.
func transitions(ctx context.Context, tx *sql.Tx, root int64) ([]evidence.Transition, error) {
	rows, err := tx.QueryContext(ctx, `select id,body->>'revision',body->>'action' from planning_events
 where requirement_id=? and json_type(body,'$.revision')='integer'
 and body->>'action' in ('submit','return','confirm','transfer','continue','cancel')
 order by id desc limit 8`, root)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var result []evidence.Transition
	for rows.Next() {
		e := evidence.Transition{RequirementID: root}
		if err = rows.Scan(&e.EventID, &e.Round, &e.Action); err != nil {
			return nil, err
		}
		result = append(result, e)
	}
	return result, rows.Err()
}

// A workflow edit is tied to the exact signed source, including all children.
// Standalone CLI assistance may still inspect pending or historical decisions.
func (c CodeSnapshot) CheckWorkflow(snapshot string, revision int64) error {
	if (c.HandoffStatus != "confirmed" && c.HandoffStatus != "continued") || revision < 1 || c.VersionState != "open" || c.Requirement.ParentID != 0 || !sameSource(c.Snapshot, snapshot) ||
		len(c.History) == 0 || c.History[0].Round != revision || len(c.Items) == 0 {
		return i18n.New("交付未开放或签署版本已变化，请重新确认")
	}
	valid := false
	for _, item := range c.Items {
		if item.Round != revision || (item.State != evidence.Valid && item.Required) {
			return i18n.New("存在无法核实的必答项，请重新确认")
		}
		valid = valid || item.State == evidence.Valid
	}
	if !valid {
		return i18n.New("缺少可核实的签署结论")
	}
	return nil
}
