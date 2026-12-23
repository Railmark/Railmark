package main

import (
	"context"
	"path/filepath"
	"strings"
	"time"

	"railmark/internal/automation/bot"
	"railmark/internal/automation/evidence"
	"railmark/internal/automation/mem0"
	"railmark/internal/automation/workspace"
	"railmark/lib/i18n"
)

const maxCloudDraftRepoTargets = 6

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
	ctx, cleanup := registerSpaceCancel(ctx, &a.desk.spaces)
	defer cleanup()
	ctx, stopScope, err := a.desk.spaces.git.registerCloudScopeCancel(ctx, req.GitScope)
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
	authReq := cloudAuthRequest{
		GitScope:      req.GitScope,
		CloudTeamID:   req.CloudTeamID,
		RequirementID: req.RequirementID,
		Revision:      req.Revision,
		RunID:         req.RunID, StepID: req.StepID, Epoch: req.Epoch, Round: req.Round,
		LeaseID:    req.LeaseID,
		LeaseToken: req.LeaseToken,
		Action:     action,
		Snapshot:   req.Snapshot,
	}
	authRes, err := a.authorizeCloud(ctx, authReq)
	if err != nil {
		return bot.WorkflowReply{}, sanitizeCloudError(err)
	}
	refresh := func(c context.Context) (cloudAuthResult, error) {
		c, cancel := context.WithTimeout(c, 8*time.Second)
		defer cancel()
		result, err := a.authorizeCloud(c, authReq)
		if err == nil {
			err = a.verifyCloudDraftTargets(c, req)
		}
		return result, err
	}
	ctx, stopGrant := watchCloudGrant(ctx, authRes, refresh)
	defer stopGrant()
	if err := a.verifyCloudDraftTargets(ctx, req); err != nil {
		return bot.WorkflowReply{}, sanitizeCloudError(err)
	}

	baseGuard := func(c context.Context) error {
		if c.Err() != nil {
			return c.Err()
		}
		g := &a.desk.spaces.git
		g.mu.Lock()
		ok := g.matchesCloudScope(req.GitScope)
		g.mu.Unlock()
		if !ok {
			return staleGit
		}
		fresh, err := refresh(c)
		if err != nil {
			return err
		}
		if !sameGrant(authRes, fresh) {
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
		a.desk.spaces.mu.Lock()
		dir, profile = a.desk.spaces.dir, a.desk.spaces.profile.Profile
		a.desk.spaces.mu.Unlock()
	}

	var packetPtr *evidence.Packet
	if req.RequirementID > 0 {
		evReq := evidence.Request{
			RequirementID:  req.RequirementID,
			SignedRevision: req.Revision,
			Title:          authRes.Source.Title,
			Scope:          authRes.Source.Scope,
			Acceptance:     authRes.Source.Acceptance,
			Implementation: authRes.Source.Implementation,
			Children:       authRes.Source.Children,
			Deliveries:     summaries,
		}
		var rank []int
		if req.Revision > 0 && dir != "" && profile != "" {
			settings := loadCodeSettings(dir)
			if settings.Mem0.Enabled {
				if err := guard(ctx); err != nil {
					return bot.WorkflowReply{}, sanitizeCloudError(err)
				}
				adapter := mem0.Adapter{
					Config:  settings.Mem0,
					Team:    req.CloudTeamID,
					Space:   cloudMem0Space(req.GitScope, req.CloudTeamID),
					Profile: profile,
					Dir:     dir,
					Check:   guard,
					Retired: nil,
				}
				rank, _ = adapter.Rank(ctx, evReq, authRes.Items)
				if ctx.Err() != nil {
					return bot.WorkflowReply{}, sanitizeCloudError(ctx.Err())
				}
			}
		}
		packet, overflow := evidence.Assemble(evReq, authRes.Items, rank, codeLocs, len(req.Targets) > 1)
		if overflow {
			return bot.WorkflowReply{}, i18n.New("当前范围或验收条件超过上下文限制，无法完整传入")
		}
		packetPtr = &packet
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

func (a *Automation) prepareCloudDraftCode(ctx context.Context, req WorkflowDraftRequest, src cloudCanonicalSource) (context.Context, func(), []evidence.Location, []evidence.DeliverySummary, string, string, func(context.Context) error, error) {
	noop := func() {}
	if a.desk == nil || req.GitScope == "" || req.CloudTeamID <= 0 || req.Revision <= 0 {
		return ctx, noop, nil, nil, "", "", nil, i18n.New("云端代码定位参数无效")
	}
	type summaryKey struct {
		projectID, dirID int64
		group, branch    string
	}
	type repoBranchKey struct{ dir, branch string }
	verified := make([]verifiedCloudRepo, 0, len(req.Targets))
	repoTargets := make([]workspace.RepoTarget, 0, min(len(req.Targets), maxCloudDraftRepoTargets))
	summaries := make([]evidence.DeliverySummary, 0, len(req.Targets))
	seenBindings := make(map[[2]int64]bool, len(req.Targets))
	seenSummaries := make(map[summaryKey]bool, len(req.Targets))
	seenRepoTargets := make(map[repoBranchKey]bool, min(len(req.Targets), maxCloudDraftRepoTargets))
	var cleanups []func()
	cleanupAll := func() {
		for i := len(cleanups) - 1; i >= 0; i-- {
			cleanups[i]()
		}
	}
	for _, t := range req.Targets {
		branch := strings.TrimSpace(t.Branch)
		group := strings.TrimSpace(t.Group)
		if t.ProjectID <= 0 || t.DirectoryID <= 0 || branch == "" || strings.HasPrefix(branch, "-") || strings.HasPrefix(branch, "refs/") {
			cleanupAll()
			return ctx, noop, nil, nil, "", "", nil, i18n.New("云端交付目标或分支无效")
		}
		v, err := a.desk.verifyCloudBinding(ctx, req.GitScope, t.ProjectID, t.DirectoryID)
		if err != nil {
			cleanupAll()
			return ctx, noop, nil, nil, "", "", nil, err
		}
		bindKey := [2]int64{t.ProjectID, t.DirectoryID}
		if !seenBindings[bindKey] {
			seenBindings[bindKey] = true
			cctx, cancel, err := a.desk.spaces.git.registerCloudCancel(ctx, req.GitScope, v.binding)
			if err != nil {
				cleanupAll()
				return ctx, noop, nil, nil, "", "", nil, err
			}
			ctx = cctx
			cleanups = append(cleanups, cancel)
			verified = append(verified, v)
		}
		sumKey := summaryKey{t.ProjectID, t.DirectoryID, group, branch}
		if !seenSummaries[sumKey] {
			seenSummaries[sumKey] = true
			summaries = append(summaries, evidence.DeliverySummary{Project: v.repo.ProjectName, Group: group, Branch: branch})
		}
		rbKey := repoBranchKey{v.repo.Directory.Path, branch}
		if !seenRepoTargets[rbKey] && len(repoTargets) < maxCloudDraftRepoTargets {
			seenRepoTargets[rbKey] = true
			repoTargets = append(repoTargets, workspace.RepoTarget{
				Project: v.repo.ProjectName, Directory: v.repo.Directory.Path, Branch: branch, Group: group,
			})
		}
	}
	bases, err := workspace.ProbeBranches(ctx, repoTargets)
	if err != nil {
		cleanupAll()
		return ctx, noop, nil, nil, "", "", nil, err
	}
	guard := func(c context.Context) error {
		if c.Err() != nil {
			return c.Err()
		}
		for _, initial := range verified {
			now, err := a.desk.verifyCloudBinding(c, req.GitScope, initial.binding.ProjectID, initial.binding.DirectoryID)
			if err != nil || now.binding != initial.binding || now.repo.Directory.Path != initial.repo.Directory.Path || now.repo.Identity != initial.repo.Identity {
				return staleGit
			}
		}
		return workspace.CheckBranches(c, repoTargets, bases)
	}
	if err := guard(ctx); err != nil {
		cleanupAll()
		return ctx, noop, nil, nil, "", "", nil, err
	}
	activeTargets := make([]workspace.RepoTarget, 0, len(repoTargets))
	for _, t := range repoTargets {
		if bases[t.Directory+"\x00"+t.Branch] != "" {
			activeTargets = append(activeTargets, t)
		}
	}
	settings := loadCodeSettings(verified[0].dir)
	var codeLocs []evidence.Location
	if settings.TokenSave.Enabled && len(activeTargets) > 0 {
		evReq := evidence.Request{
			RequirementID: req.RequirementID, Title: src.Title, Scope: src.Scope,
			Acceptance: src.Acceptance, Implementation: src.Implementation, Children: src.Children, Deliveries: summaries,
		}
		codeLocs, _, err = workspace.LocateTargets(ctx, filepath.Join(verified[0].dir, "automation"), settings.TokenSave.Binary, activeTargets, bases, evReq, guard)
		if err != nil {
			cleanupAll()
			return ctx, noop, nil, nil, "", "", nil, err
		}
		if len(repoTargets) > 1 && len(activeTargets) == 1 {
			for i := range codeLocs {
				if codeLocs[i].Project == "" {
					codeLocs[i].Project = activeTargets[0].Project
				}
			}
		}
	}
	return ctx, cleanupAll, codeLocs, summaries, verified[0].dir, verified[0].profile, guard, nil
}
