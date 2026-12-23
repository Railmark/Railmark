package main

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"railmark/internal/automation/evidence"
	"railmark/lib/i18n"
)

// CloudSessionRequest delivers the in-memory short-lived Supabase session token
// from the authenticated desktop renderer. Tokens are never persisted to disk
// or forwarded to CLI, TokenSave, or Mem0.
type CloudSessionRequest struct {
	GitScope       string `json:"gitScope"`
	CloudTeamID    int64  `json:"cloudTeamId"`
	Endpoint       string `json:"endpoint"`
	PublishableKey string `json:"publishableKey"`
	AccessToken    string `json:"accessToken"`
}

type cloudAuthRequest struct {
	GitScope      string
	CloudTeamID   int64
	RequirementID int64
	Revision      int64
	ProjectID     int64
	Group         string
	Branch        string
	RunID, StepID string
	Epoch, Round  int
	LeaseID       string
	LeaseToken    string
	Action        string
	Snapshot      string
}

type cloudAuthResult struct {
	UserID    string
	ActorID   int64
	Source    cloudCanonicalSource
	Items     []evidence.Item
	SignerID  int64
	Revision  int64
	ConfirmID int64
	Deadline  time.Time
	Authority cloudAuthority
}

func (a *Automation) cloudAuthState() *cloudSessionState {
	return &a.desk.spaces.cloudAuth
}

func (a *Automation) jobRegistryState() *jobRegistry {
	return &a.desk.spaces.jobs
}

// ConfigureCloudSession binds an in-memory Supabase user session to the active
// cloud gitScope. Passing an empty accessToken or gitScope clears the session and
// cancels all active cloud tasks bound to the previous scope.
func (a *Automation) ConfigureCloudSession(req CloudSessionRequest) error {
	if a.desk == nil {
		return i18n.Display(i18n.New("桌面服务未初始化"))
	}
	if strings.TrimSpace(req.AccessToken) == "" || strings.TrimSpace(req.GitScope) == "" {
		state := a.cloudAuthState()
		state.mu.Lock()
		old := state.scope
		state.scope, state.accessToken, state.publishableKey, state.endpoint, state.cloudTeamID = "", "", "", "", 0
		state.mu.Unlock()
		if old != "" {
			a.jobRegistryState().cancelScope(old)
		}
		return nil
	}
	if req.CloudTeamID <= 0 || strings.TrimSpace(req.PublishableKey) == "" {
		return i18n.Display(i18n.New("云端会话参数无效"))
	}
	if isServiceRoleKey(req.PublishableKey) || isServiceRoleKey(req.AccessToken) {
		return i18n.Display(i18n.New("拒绝接受 service_role 凭据"))
	}
	endpoint, err := validateCloudEndpoint(req.Endpoint)
	if err != nil {
		return i18n.Display(err)
	}
	parsed, err := parseCloudGitScope(req.GitScope)
	if err != nil {
		return i18n.Display(err)
	}
	if parsed.teamID != req.CloudTeamID || !strings.EqualFold(parsed.origin, endpoint) {
		return i18n.Display(i18n.New("云端作用域与团队或端点不一致"))
	}
	if !validPublishableKey(req.PublishableKey) {
		return i18n.Display(i18n.New("云端公钥与部署配置不匹配"))
	}
	g := &a.desk.spaces.git
	g.mu.Lock()
	if !g.matchesCloudScope(req.GitScope) {
		g.mu.Unlock()
		return i18n.Display(staleGit)
	}
	state := a.cloudAuthState()
	state.mu.Lock()
	prevScope := state.scope
	state.scope = req.GitScope
	state.cloudTeamID = req.CloudTeamID
	state.endpoint = endpoint
	state.publishableKey = strings.TrimSpace(req.PublishableKey)
	state.accessToken = strings.TrimSpace(req.AccessToken)
	state.mu.Unlock()
	g.mu.Unlock()
	if prevScope != "" && prevScope != req.GitScope {
		a.jobRegistryState().cancelScope(prevScope)
	}
	return nil
}

func (a *Automation) authorizeCloud(ctx context.Context, req cloudAuthRequest) (cloudAuthResult, error) {
	var zero cloudAuthResult
	if req.GitScope == "" || req.CloudTeamID <= 0 {
		return zero, i18n.New("缺少云端作用域或团队标识，拒绝执行")
	}
	parsed, err := parseCloudGitScope(req.GitScope)
	if err != nil {
		return zero, err
	}
	if parsed.teamID != req.CloudTeamID {
		return zero, i18n.New("gitScope 与 cloudTeamId 不一致，拒绝执行")
	}
	if a.desk == nil {
		return zero, i18n.New("桌面服务未初始化")
	}
	sess, ok := a.cloudAuthState().snapshot(req.GitScope, req.CloudTeamID)
	if !ok {
		return zero, i18n.New("缺少有效云端授权会话，拒绝执行")
	}
	if !strings.EqualFold(parsed.origin, sess.endpoint) {
		return zero, i18n.New("gitScope 端点与授权会话不一致")
	}
	client := newCloudAuthClient()
	defer client.CloseIdleConnections()

	if req.RequirementID <= 0 || req.StepID == "" || req.RunID == "" || req.Round <= 0 || req.LeaseID == "" || req.LeaseToken == "" || req.Snapshot == "" {
		return zero, i18n.New("缺少运行实例、节点轮次或真实任务租约")
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	started := time.Now()
	rpcBody := map[string]any{
		"p_team_id":        req.CloudTeamID,
		"p_requirement_id": req.RequirementID,
		"p_action":         req.Action,
		"p_step_id":        req.StepID,
		"p_run_id":         req.RunID,
	}
	if strings.TrimSpace(req.Snapshot) != "" {
		rpcBody["p_snapshot"] = req.Snapshot
	}
	if req.Revision > 0 {
		rpcBody["p_handoff_revision"] = req.Revision
	}
	if req.ProjectID > 0 {
		rpcBody["p_project_id"] = req.ProjectID
		rpcBody["p_group"] = strings.TrimSpace(req.Group)
		rpcBody["p_branch"] = strings.TrimSpace(req.Branch)
	}
	if strings.TrimSpace(req.LeaseID) != "" {
		rpcBody["p_lease_id"] = strings.TrimSpace(req.LeaseID)
	}
	if strings.TrimSpace(req.LeaseToken) != "" {
		rpcBody["p_lease_token"] = strings.TrimSpace(req.LeaseToken)
	}
	var rpcResp cloudRPCGrant
	if _, err := cloudPostJSON(ctx, client, sess, "/rest/v1/rpc/workflow_execution_authorize", rpcBody, &rpcResp); err != nil {
		return zero, err
	}
	if !rpcResp.Authorized {
		msg := strings.TrimSpace(rpcResp.Message)
		if msg == "" {
			err := i18n.New("云端执行授权被拒绝")
			if rpcResp.ErrorCode != "" {
				return zero, i18n.Errorf("[%s] %s", rpcResp.ErrorCode, err)
			}
			return zero, err
		}
		if rpcResp.ErrorCode != "" {
			return zero, fmt.Errorf("[%s] %s", rpcResp.ErrorCode, msg)
		}
		return zero, errors.New(msg)
	}
	res, err := rpcResp.validate(req, parsed.userID, req.Action, started)
	if err != nil {
		return zero, err
	}
	res, err = a.authorizeCloudRequirement(ctx, client, sess, req, res)
	if err == nil && !time.Now().Before(res.Deadline) {
		return zero, i18n.New("云端授权已过期")
	}
	return res, err
}
