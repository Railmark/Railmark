package main

import (
	"encoding/json"
	"reflect"
	"slices"
	"strings"

	"railmark/internal/automation/evidence"
	"railmark/lib/i18n"
)

type cloudCanonicalSource struct {
	Title          string                      `json:"title"`
	Scope          string                      `json:"scope"`
	Implementation string                      `json:"implementation"`
	Acceptance     string                      `json:"acceptance"`
	Children       []evidence.ChildRequirement `json:"children"`
}

type cloudHandoffQuestion struct {
	ID            string `json:"id"`
	Question      string `json:"question"`
	Impact        string `json:"impact"`
	Suggestion    string `json:"suggestion"`
	Required      bool   `json:"required"`
	NeedsRevision bool   `json:"needsRevision"`
	Revision      int64  `json:"revision"`
	Answer        string `json:"answer"`
	AnswerState   string `json:"answerState"`
	AnswerActorID int64  `json:"answerActorId"`
}

func (q cloudHandoffQuestion) sameOrigin(other cloudHandoffQuestion) bool {
	return q.ID == other.ID &&
		q.Question == other.Question &&
		q.Impact == other.Impact &&
		q.Suggestion == other.Suggestion &&
		q.Required == other.Required
}

type cloudHandoffBody struct {
	RequirementID  int64                  `json:"requirementId"`
	ActorID        int64                  `json:"actorId"`
	ActorName      string                 `json:"actorName"`
	ProductActorID int64                  `json:"productActorId"`
	EngineerID     int64                  `json:"engineerId"`
	Revision       int64                  `json:"revision"`
	Action         string                 `json:"action"`
	Status         string                 `json:"status"`
	ResumeStatus   string                 `json:"resumeStatus"`
	Local          bool                   `json:"local"`
	Snapshot       string                 `json:"snapshot"`
	CreatedAt      string                 `json:"createdAt"`
	Questions      []cloudHandoffQuestion `json:"questions"`
}

type cloudHandoffRow struct {
	ID     int64           `json:"id"`
	Source json.RawMessage `json:"source"`
	Body   json.RawMessage `json:"body"`
}

func normalizeCloudSource(src cloudCanonicalSource) cloudCanonicalSource {
	if len(src.Children) == 0 {
		src.Children = nil
		return src
	}
	children := make([]evidence.ChildRequirement, len(src.Children))
	copy(children, src.Children)
	slices.SortFunc(children, func(a, b evidence.ChildRequirement) int {
		if a.ID < b.ID {
			return -1
		}
		if a.ID > b.ID {
			return 1
		}
		return 0
	})
	src.Children = children
	return src
}

func parseCloudCanonicalSource(raw []byte) (cloudCanonicalSource, error) {
	var src cloudCanonicalSource
	if len(raw) == 0 || json.Unmarshal(raw, &src) != nil {
		return cloudCanonicalSource{}, i18n.New("云端签署快照格式无效")
	}
	return normalizeCloudSource(src), nil
}

func sameCloudSource(a, b cloudCanonicalSource) bool {
	return reflect.DeepEqual(normalizeCloudSource(a), normalizeCloudSource(b))
}

func verifyCloudHandoff(
	reqID, expectedRevision int64,
	live cloudCanonicalSource,
	rows []cloudHandoffRow,
	isActiveHuman func(actorID int64) bool,
) ([]evidence.Item, int64, error) {
	if expectedRevision <= 0 {
		return nil, 0, i18n.New("请先在需求交接中由产品确认当前版本")
	}
	if len(rows) == 0 {
		return nil, 0, i18n.New("未找到权威云端签署记录")
	}
	// Rows arrive ordered descending by id; reverse to chronological order.
	ordered := make([]cloudHandoffRow, len(rows))
	for i := range rows {
		ordered[i] = rows[len(rows)-1-i]
	}
	type parsedEvent struct {
		id     int64
		source cloudCanonicalSource
		body   cloudHandoffBody
	}
	events := make([]parsedEvent, 0, len(ordered))
	submitIdx := -1
	for _, row := range ordered {
		var body cloudHandoffBody
		if json.Unmarshal(row.Body, &body) != nil || body.RequirementID != reqID {
			return nil, 0, i18n.New("云端签署记录不完整或不属于当前需求")
		}
		src, err := parseCloudCanonicalSource(row.Source)
		if err != nil && len(body.Snapshot) > 0 {
			src, err = parseCloudCanonicalSource([]byte(body.Snapshot))
		}
		if err != nil {
			return nil, 0, err
		}
		events = append(events, parsedEvent{id: row.ID, source: src, body: body})
		if body.Action == "submit" {
			submitIdx = len(events) - 1
		}
	}
	if submitIdx < 0 {
		return nil, 0, i18n.New("未找到云端签署发起记录")
	}
	round := events[submitIdx:]
	submit := round[0]
	var confirm parsedEvent
	hasConfirm := false
	for _, ev := range round {
		if ev.body.Action == "confirm" {
			confirm = ev
			hasConfirm = true
		}
	}
	last := round[len(round)-1]
	stage := last.body.Status
	if stage == "transfer" {
		stage = last.body.ResumeStatus
	}
	if stage == "canceled" {
		return nil, 0, i18n.New("需求交接已取消，拒绝执行")
	}
	if !hasConfirm || (stage != "confirmed" && stage != "continued") {
		return nil, 0, i18n.New("当前需求尚未由产品完成云端签署确认")
	}
	if confirm.body.Local || confirm.body.Status != "confirmed" || confirm.body.ActorID <= 0 ||
		confirm.body.ActorID != confirm.body.ProductActorID {
		return nil, 0, i18n.New("云端签署身份无效")
	}
	if confirm.body.Revision != expectedRevision || submit.body.Revision != expectedRevision || last.body.Revision != expectedRevision {
		return nil, 0, i18n.New("需求签署版本已更新，请刷新后重试")
	}
	if !isActiveHuman(confirm.body.ActorID) {
		return nil, 0, i18n.New("签署人已失效或无团队权限，拒绝沿用旧签署")
	}
	if !sameCloudSource(live, submit.source) || !sameCloudSource(live, confirm.source) || !sameCloudSource(live, last.source) {
		return nil, 0, i18n.New("需求内容已相对权威签署快照变化，请重新签署")
	}
	if !reflect.DeepEqual(confirm.body.Questions, last.body.Questions) {
		return nil, 0, i18n.New("签署结论已发生变化，请重新核对")
	}

	originals := make(map[string]cloudHandoffQuestion, len(submit.body.Questions))
	counts := make(map[string]int, len(submit.body.Questions)+len(last.body.Questions))
	for _, q := range submit.body.Questions {
		originals[q.ID] = q
		counts[q.ID]++
	}
	for _, q := range last.body.Questions {
		counts[q.ID]++
	}
	items := make([]evidence.Item, 0, len(last.body.Questions))
	seen := make(map[string]bool, len(last.body.Questions))
	for _, q := range last.body.Questions {
		if seen[q.ID] {
			continue
		}
		seen[q.ID] = true
		orig, hasOrig := originals[q.ID]
		item := evidence.Item{
			RequirementID: reqID,
			Round:         last.body.Revision,
			Revision:      q.Revision,
			ID:            q.ID,
			Question:      q.Question,
			Scope:         q.Impact,
			EventID:       last.id,
			State:         evidence.Review,
			Required:      q.Required,
		}
		valid := hasOrig && counts[q.ID] == 2 && strings.TrimSpace(q.ID) != "" && q.Revision > 0 &&
			strings.TrimSpace(q.Question) != "" && strings.TrimSpace(q.Impact) != "" &&
			orig.sameOrigin(q) && orig.AnswerState != "confirmed"
		switch {
		case !valid:
			item.Source = "问题修订或适用范围待核对"
		case q.NeedsRevision:
			item.State = evidence.Review
			item.Source = "需重新确认"
		case q.AnswerState == "confirmed" && q.AnswerActorID == confirm.body.ActorID && strings.TrimSpace(q.Answer) != "":
			item.State = evidence.Valid
			item.Answer = q.Answer
			item.EventID = confirm.id
			item.Signer = confirm.body.ActorID
			item.At = confirm.body.CreatedAt
			item.Source = "云端签署记录"
		case q.AnswerState == "empty" || strings.TrimSpace(q.Answer) == "":
			if q.Required {
				return nil, 0, i18n.New("权威签署记录中存在未决必答项")
			}
			item.State = evidence.Pending
			item.Source = "待决定"
		default:
			item.State = evidence.Review
			item.Source = "结论已失效或待复核"
		}
		items = append(items, item)
	}
	evidence.Related(items)
	return items, confirm.body.ActorID, nil
}
