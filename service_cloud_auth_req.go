package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"railmark/internal/automation/evidence"
	"railmark/lib/i18n"
)

type cloudRequirementRow struct {
	Title          string `json:"title"`
	Scope          string `json:"scope"`
	Implementation string `json:"implementation"`
	Acceptance     string `json:"acceptance"`
}

func (a *Automation) authorizeCloudRequirement(
	ctx context.Context,
	client *http.Client,
	sess cloudSessionState,
	req cloudAuthRequest,
	res cloudAuthResult,
) (cloudAuthResult, error) {
	var zero cloudAuthResult
	if req.Action == "clarify" || req.Action == "spec_review" {
		var reqRows []cloudRequirementRow
		if _, err := cloudGetJSON(ctx, client, sess,
			fmt.Sprintf("/rest/v1/requirements?team_id=eq.%d&id=eq.%d&select=title,scope,implementation,acceptance", req.CloudTeamID, req.RequirementID),
			&reqRows); err != nil {
			return zero, err
		}
		if len(reqRows) != 1 {
			return zero, i18n.New("需求不存在或不属于当前团队")
		}
		row := reqRows[0]
		var childRows []evidence.ChildRequirement
		if _, err := cloudGetJSON(ctx, client, sess,
			fmt.Sprintf("/rest/v1/requirements?team_id=eq.%d&parent_id=eq.%d&order=id.asc&select=id,title,scope,implementation,acceptance", req.CloudTeamID, req.RequirementID),
			&childRows); err != nil {
			return zero, err
		}
		live := normalizeCloudSource(cloudCanonicalSource{
			Title: row.Title, Scope: row.Scope, Implementation: row.Implementation,
			Acceptance: row.Acceptance, Children: childRows,
		})
		requested, err := parseCloudCanonicalSource([]byte(req.Snapshot))
		if err != nil || !sameCloudSource(requested, live) {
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
	var confirm, submit []cloudHandoffRow
	if _, err := cloudGetJSON(ctx, client, sess, base+fmt.Sprintf("&id=eq.%d", res.ConfirmID), &confirm); err != nil {
		return zero, err
	}
	filter := "&" + url.Values{"body->>action": {"eq.submit"}, "body->>revision": {"eq." + strconv.FormatInt(req.Revision, 10)}, "id": {"lt." + strconv.FormatInt(res.ConfirmID, 10)}, "order": {"id.desc"}, "limit": {"1"}}.Encode()
	if _, err := cloudGetJSON(ctx, client, sess, base+filter, &submit); err != nil {
		return zero, err
	}
	if len(confirm) != 1 || confirm[0].ID != res.ConfirmID || len(submit) != 1 {
		return zero, i18n.New("云端签署记录不完整")
	}
	live, err := parseCloudCanonicalSource(confirm[0].Source)
	if err != nil {
		return zero, err
	}
	requested, err := parseCloudCanonicalSource([]byte(req.Snapshot))
	if err != nil || !sameCloudSource(requested, live) {
		return zero, i18n.New("签署快照不符")
	}
	res.Source = live
	items, _, err := verifyCloudHandoff(req.RequirementID, req.Revision, live, []cloudHandoffRow{confirm[0], submit[0]}, func(id int64) bool { return id == res.SignerID })
	if err != nil {
		return zero, err
	}
	res.Items = items
	return res, nil
}

func (a *Automation) verifyCloudDraftTargets(ctx context.Context, req WorkflowDraftRequest) error {
	if len(req.Targets) == 0 {
		return nil
	}
	sess, ok := a.cloudAuthState().snapshot(req.GitScope, req.CloudTeamID)
	if !ok {
		return i18n.New("缺少有效云端授权会话，拒绝执行")
	}
	client := newCloudAuthClient()
	defer client.CloseIdleConnections()
	type target struct {
		ProjectID int64  `json:"project_id"`
		Group     string `json:"group_name"`
		Branch    string `json:"branch"`
	}
	var rows []target
	if _, err := cloudGetJSON(ctx, client, sess, fmt.Sprintf("/rest/v1/deliveries?team_id=eq.%d&requirement_id=eq.%d&select=project_id,group_name,branch", req.CloudTeamID, req.RequirementID), &rows); err != nil {
		return err
	}
	active := make(map[target]bool, len(rows))
	for _, row := range rows {
		active[row] = true
	}
	for _, t := range req.Targets {
		if !active[target{t.ProjectID, strings.TrimSpace(t.Group), strings.TrimSpace(t.Branch)}] {
			return i18n.New("云端交付目标或分支与服务端记录不一致")
		}
	}
	return nil
}

func (c cloudCanonicalSource) marshal() string {
	b, _ := json.Marshal(normalizeCloudSource(c))
	return string(b)
}
