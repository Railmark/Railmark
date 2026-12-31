package cloud

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"

	"railmark/internal/automation/evidence"
	"railmark/lib/i18n"
)

type cloudRequirementRow struct {
	Title          string `json:"title"`
	Scope          string `json:"scope"`
	Implementation string `json:"implementation"`
	Acceptance     string `json:"acceptance"`
}

func authorizeCloudRequirement(
	ctx context.Context,
	client *http.Client,
	sess Session,
	req AuthRequest,
	res Grant,
) (Grant, error) {
	var zero Grant
	if req.Action == "clarify" || req.Action == "spec_review" {
		var reqRows []cloudRequirementRow
		if _, err := GetJSON(ctx, client, sess,
			fmt.Sprintf("/rest/v1/requirements?team_id=eq.%d&id=eq.%d&select=title,scope,implementation,acceptance", req.CloudTeamID, req.RequirementID),
			&reqRows); err != nil {
			return zero, err
		}
		if len(reqRows) != 1 {
			return zero, i18n.New("需求不存在或不属于当前团队")
		}
		row := reqRows[0]
		var childRows []evidence.ChildRequirement
		if _, err := GetJSON(ctx, client, sess,
			fmt.Sprintf("/rest/v1/requirements?team_id=eq.%d&parent_id=eq.%d&order=id.asc&select=id,title,scope,implementation,acceptance", req.CloudTeamID, req.RequirementID),
			&childRows); err != nil {
			return zero, err
		}
		live := NormalizeSource(Source{
			Title: row.Title, Scope: row.Scope, Implementation: row.Implementation,
			Acceptance: row.Acceptance, Children: childRows,
		})
		requested, err := ParseSource([]byte(req.Snapshot))
		if err != nil || !SameSource(requested, live) {
			return zero, i18n.New("需求内容已变化，拒绝执行")
		}
		res.Source = live
		return res, nil
	}
	if req.Revision <= 0 {
		return zero, i18n.New("请先在需求交接中由产品确认当前版本")
	}
	// RPC has already validated the active signer and current round. Fetch the
	// exact confirmation plus its originating submission, not a page of history.
	base := fmt.Sprintf("/rest/v1/handoff_events?team_id=eq.%d&requirement_id=eq.%d&select=id,source,body", req.CloudTeamID, req.RequirementID)
	var confirm, submit []HandoffRow
	if _, err := GetJSON(ctx, client, sess, base+fmt.Sprintf("&id=eq.%d", res.ConfirmID), &confirm); err != nil {
		return zero, err
	}
	filter := "&" + url.Values{"body->>action": {"eq.submit"}, "body->>revision": {"eq." + strconv.FormatInt(req.Revision, 10)}, "id": {"lt." + strconv.FormatInt(res.ConfirmID, 10)}, "order": {"id.desc"}, "limit": {"1"}}.Encode()
	if _, err := GetJSON(ctx, client, sess, base+filter, &submit); err != nil {
		return zero, err
	}
	if len(confirm) != 1 || confirm[0].ID != res.ConfirmID || len(submit) != 1 {
		return zero, i18n.New("云端签署记录不完整")
	}
	live, err := ParseSource(confirm[0].Source)
	if err != nil {
		return zero, err
	}
	requested, err := ParseSource([]byte(req.Snapshot))
	if err != nil || !SameSource(requested, live) {
		return zero, i18n.New("签署快照不符")
	}
	res.Source = live
	items, _, err := verifyCloudHandoff(req.RequirementID, req.Revision, live, []HandoffRow{confirm[0], submit[0]}, func(id int64) bool { return id == res.SignerID })
	if err != nil {
		return zero, err
	}
	res.Items = items
	return res, nil
}

func (c Source) Marshal() string {
	b, _ := json.Marshal(NormalizeSource(c))
	return string(b)
}
