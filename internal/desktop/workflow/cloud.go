package workflow

import (
	"context"
	"fmt"
	"strings"

	"railmark/internal/desktop/cloud"
	"railmark/lib/i18n"
)

// CloudSessionRequest delivers the in-memory short-lived Supabase session token
// from the authenticated desktop renderer. Tokens are never persisted to disk
// or forwarded to CLI, TokenSave, or Mem0.
type CloudSessionRequest cloud.SessionRequest

// ConfigureCloudSession binds an in-memory Supabase user session to the active
// cloud gitScope. Passing an empty accessToken or gitScope clears the session and
// cancels all active cloud tasks bound to the previous scope.
func (a *Automation) ConfigureCloudSession(req CloudSessionRequest) error {
	if a.desk == nil {
		return i18n.Display(i18n.New("桌面服务未初始化"))
	}
	if strings.TrimSpace(req.AccessToken) == "" || strings.TrimSpace(req.GitScope) == "" {
		old := a.desk.Spaces.Cloud.Clear()
		if old != "" {
			a.desk.Spaces.Jobs.CancelScope(old)
		}
		return nil
	}
	session := cloud.SessionRequest(req)
	if err := cloud.ValidateSession(&session); err != nil {
		return err
	}
	prevScope, err := a.git.BindSession(session)
	if err != nil {
		return i18n.Display(err)
	}
	if prevScope != "" && prevScope != req.GitScope {
		a.desk.Spaces.Jobs.CancelScope(prevScope)
	}
	return nil
}

func (a *Automation) verifyCloudDraftTargets(ctx context.Context, req WorkflowDraftRequest) error {
	if len(req.Targets) == 0 {
		return nil
	}
	sess, ok := a.desk.Spaces.Cloud.Snapshot(req.GitScope, req.CloudTeamID)
	if !ok {
		return i18n.New("缺少有效云端授权会话，拒绝执行")
	}
	client := cloud.NewClient()
	defer client.CloseIdleConnections()
	type target struct {
		ProjectID int64  `json:"project_id"`
		Group     string `json:"group_name"`
		Branch    string `json:"branch"`
	}
	var rows []target
	if _, err := cloud.GetJSON(ctx, client, sess, fmt.Sprintf("/rest/v1/deliveries?team_id=eq.%d&requirement_id=eq.%d&select=project_id,group_name,branch", req.CloudTeamID, req.RequirementID), &rows); err != nil {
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
