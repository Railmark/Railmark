package workflow

import (
	"context"
	"time"

	"railmark/internal/automation/bot"
	"railmark/internal/automation/evidence"
	"railmark/internal/automation/mem0"
	"railmark/internal/desktop"
	"railmark/internal/desktop/cloud"
	"railmark/lib/i18n"
)

func (a *Automation) runCloudWorkflowDraft(ctx context.Context, req WorkflowDraftRequest) (bot.WorkflowReply, error) {
	if req.SpaceKey != "" {
		return bot.WorkflowReply{}, i18n.New("云端编排模式不能携带本地空间标识")
	}
	if a.desk == nil || req.GitScope == "" || req.CloudTeamID <= 0 {
		return bot.WorkflowReply{}, i18n.New("缺少云端作用域或团队标识，拒绝执行")
	}
	if len(req.Targets) > 0 && req.Revision <= 0 {
		return bot.WorkflowReply{}, i18n.New("签署前澄清不得访问本地代码")
	}
	ctx, cleanup := a.desk.Spaces.Watch(ctx)
	defer cleanup()
	ctx, stopScope, err := a.git.WatchScope(ctx, req.GitScope)
	if err != nil {
		return bot.WorkflowReply{}, sanitizeCloudError(err)
	}
	defer stopScope()

	action := "review"
	if req.Revision <= 0 {
		switch req.Slot {
		case "clarifier":
			action = "clarify"
		case "spec_reviewer":
			action = "spec_review"
		default:
			return bot.WorkflowReply{}, i18n.New("签署前仅允许澄清和规格评审")
		}
	} else if len(req.Targets) > 0 {
		action = "locate"
	}
	authReq := cloud.AuthRequest{
		GitScope: req.GitScope, CloudTeamID: req.CloudTeamID,
		RequirementID: req.RequirementID, Revision: req.Revision,
		RunID: req.RunID, StepID: req.StepID, Epoch: req.Epoch, Round: req.Round,
		LeaseID: req.LeaseID, LeaseToken: req.LeaseToken, Action: action, Snapshot: req.Snapshot,
	}
	authRes, err := a.desk.Spaces.Cloud.Authorize(ctx, authReq)
	if err != nil {
		return bot.WorkflowReply{}, sanitizeCloudError(err)
	}
	refresh := func(c context.Context) (cloud.Grant, error) {
		c, cancel := context.WithTimeout(c, 8*time.Second)
		defer cancel()
		result, err := a.desk.Spaces.Cloud.Authorize(c, authReq)
		if err == nil {
			err = a.verifyCloudDraftTargets(c, req)
		}
		return result, err
	}
	ctx, stopGrant := cloud.WatchGrant(ctx, authRes, refresh)
	defer stopGrant()
	if err := a.verifyCloudDraftTargets(ctx, req); err != nil {
		return bot.WorkflowReply{}, sanitizeCloudError(err)
	}

	baseGuard := func(c context.Context) error {
		if c.Err() != nil {
			return c.Err()
		}
		if !a.git.MatchesCloudScope(req.GitScope) {
			return desktop.ErrStaleGit
		}
		fresh, err := refresh(c)
		if err != nil {
			return err
		}
		if !cloud.SameGrant(authRes, fresh) {
			return i18n.New("云端签署或需求内容已变更，已拒绝旧结果")
		}
		return c.Err()
	}
	guard := baseGuard

	var codeLocs []evidence.Location
	var summaries []evidence.DeliverySummary
	var dir, profile string
	if len(req.Targets) > 0 {
		var cleanupTargets func()
		var targetGuard func(context.Context) error
		ctx, cleanupTargets, codeLocs, summaries, dir, profile, targetGuard, err = a.prepareCloudDraftCode(ctx, req, authRes.Source)
		if err != nil {
			return bot.WorkflowReply{}, sanitizeCloudError(err)
		}
		defer cleanupTargets()
		guard = func(c context.Context) error {
			if err := baseGuard(c); err != nil {
				return err
			}
			return targetGuard(c)
		}
	} else {
		current := a.desk.Spaces.Active()
		dir, profile = current.Dir, current.Profile
	}

	packetPtr, err := a.buildCloudDraftPacket(ctx, req, authRes, summaries, codeLocs, dir, profile, guard)
	if err != nil {
		return bot.WorkflowReply{}, sanitizeCloudError(err)
	}
	envelope, err := evidence.BuildCloudWorkflowEnvelopeWithEvidence(req.Payload, packetPtr)
	if err != nil {
		return bot.WorkflowReply{}, sanitizeCloudError(err)
	}
	if err = guard(ctx); err != nil {
		return bot.WorkflowReply{}, sanitizeCloudError(err)
	}
	path, err := directConfigPath()
	if err != nil && req.Provider == "grok" {
		return bot.WorkflowReply{}, sanitizeCloudError(err)
	}
	reply, err := bot.WorkflowDraft(ctx, path, req.Provider, req.Model, envelope)
	if err == nil {
		err = guard(ctx)
	}
	if err != nil {
		return bot.WorkflowReply{}, sanitizeCloudError(err)
	}
	return reply, nil
}

func (a *Automation) buildCloudDraftPacket(
	ctx context.Context, req WorkflowDraftRequest, authRes cloud.Grant,
	summaries []evidence.DeliverySummary, codeLocs []evidence.Location,
	dir, profile string, guard func(context.Context) error,
) (*evidence.Packet, error) {
	if req.RequirementID <= 0 {
		return nil, nil
	}
	evReq := evidence.Request{
		RequirementID: req.RequirementID, SignedRevision: req.Revision,
		Title: authRes.Source.Title, Scope: authRes.Source.Scope,
		Acceptance: authRes.Source.Acceptance, Implementation: authRes.Source.Implementation,
		Children: authRes.Source.Children, Deliveries: summaries,
	}
	var rank []int
	if req.Revision > 0 && dir != "" && profile != "" {
		if settings := loadCodeSettings(dir); settings.Mem0.Enabled {
			if err := guard(ctx); err != nil {
				return nil, err
			}
			adapter := mem0.Adapter{
				Config: settings.Mem0, Team: req.CloudTeamID,
				Space:   cloudMem0Space(req.GitScope, req.CloudTeamID),
				Profile: profile, Dir: dir, Check: guard,
			}
			rank, _ = adapter.Rank(ctx, evReq, authRes.Items)
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
		}
	}
	packet, overflow := evidence.Assemble(evReq, authRes.Items, rank, codeLocs, len(req.Targets) > 1)
	if overflow {
		return nil, i18n.New("当前范围或验收条件超过上下文限制，无法完整传入")
	}
	return &packet, nil
}
