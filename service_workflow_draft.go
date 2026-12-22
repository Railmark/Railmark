package main

import (
	"context"
	"errors"
	"path/filepath"
	"reflect"

	"railmark/internal/automation/bot"
	"railmark/internal/automation/evidence"
	"railmark/internal/automation/mem0"
	"railmark/internal/automation/workspace"
	"railmark/internal/railmark"
)

func (a *Automation) runLocalWorkflowDraft(ctx context.Context, req WorkflowDraftRequest) (bot.WorkflowReply, error) {
	if req.SpaceKey == "" || req.RequirementID <= 0 {
		return bot.WorkflowReply{}, changed
	}
	ctx, cleanup, sess, err := enterLocalSpace(ctx, a, req.SpaceKey, true)
	if err != nil {
		return bot.WorkflowReply{}, err
	}
	defer cleanup()

	refs := make([]railmark.DeliveryRef, len(req.Targets))
	for i, t := range req.Targets {
		refs[i] = railmark.DeliveryRef{DirectoryID: t.DirectoryID, Group: t.Group, Branch: t.Branch}
	}
	read := func(c context.Context) (railmark.WorkflowSnapshot, error) {
		if c.Err() != nil {
			return railmark.WorkflowSnapshot{}, c.Err()
		}
		return sess.store.WorkflowSnapshot(c, sess.team, sess.key, req.RequirementID, refs)
	}
	first, err := read(ctx)
	if err != nil {
		return bot.WorkflowReply{}, err
	}
	if err := first.CheckWorkflowDraft(req.Snapshot, req.Revision, req.Slot); err != nil {
		return bot.WorkflowReply{}, err
	}
	repoTargets, summaries := workflowRepoTargets(first.Deliveries)
	bases, err := workspace.ProbeBranches(ctx, repoTargets)
	if err != nil {
		return bot.WorkflowReply{}, err
	}
	guard := func(c context.Context) error {
		if c.Err() != nil {
			return c.Err()
		}
		next, err := read(c)
		if err != nil || !reflect.DeepEqual(next, first) {
			return changed
		}
		if err := workspace.CheckBranches(c, repoTargets, bases); err != nil {
			return changed
		}
		return c.Err()
	}
	if err := guard(ctx); err != nil {
		return bot.WorkflowReply{}, err
	}

	r := first.Requirement
	evReq := evidence.Request{
		History:       first.History,
		RequirementID: r.ID,
		Title:         r.Title,
		Background:    r.Background,
		Scope:         r.Scope,
		Acceptance:    r.Acceptance,
		Deliveries:    summaries,
	}
	if len(first.Deliveries) == 1 {
		d := first.Deliveries[0]
		evReq.Project, evReq.Branch, evReq.Group = d.ProjectName, d.Branch, d.Group
	}
	settings := loadCodeSettings(sess.dir)
	var codeLocs []evidence.Location
	if settings.TokenSave.Enabled && len(repoTargets) > 0 {
		codeLocs, _, err = workspace.LocateTargets(ctx, filepath.Join(sess.dir, "automation"), settings.TokenSave.Binary, repoTargets, bases, evReq, guard)
		if err != nil {
			return bot.WorkflowReply{}, err
		}
	}
	var rank []int
	if settings.Mem0.Enabled {
		if err := guard(ctx); err != nil {
			return bot.WorkflowReply{}, err
		}
		adapter := mem0.Adapter{
			Config:  settings.Mem0,
			Team:    sess.team,
			Space:   sess.key,
			Profile: sess.profile,
			Dir:     sess.dir,
			Check:   guard,
			Retired: sess.store.CodeTargetRetired,
		}
		rank, _ = adapter.Rank(ctx, evReq, first.Items)
		if ctx.Err() != nil {
			return bot.WorkflowReply{}, ctx.Err()
		}
	}
	envelope, err := evidence.BuildWorkflowEnvelope(evReq, first.Snapshot, first.Items, rank, codeLocs, len(repoTargets) > 1, req.Payload, req.Slot)
	if err != nil {
		return bot.WorkflowReply{}, err
	}
	if err := guard(ctx); err != nil {
		return bot.WorkflowReply{}, err
	}
	configPath := filepath.Join(sess.dir, "ai-providers.json")
	reply, err := bot.WorkflowDraft(ctx, configPath, req.Provider, req.Model, envelope)
	if err != nil {
		return bot.WorkflowReply{}, err
	}
	if err := guard(ctx); err != nil {
		return bot.WorkflowReply{}, err
	}
	return reply, nil
}

func (a *Automation) runCloudWorkflowDraft(ctx context.Context, req WorkflowDraftRequest) (bot.WorkflowReply, error) {
	if req.SpaceKey != "" {
		return bot.WorkflowReply{}, errors.New("云端编排模式不能携带本地空间标识")
	}
	if a.desk != nil {
		var cleanup func()
		ctx, cleanup = registerSpaceCancel(ctx, &a.desk.spaces)
		defer cleanup()
	}
	envelope, err := evidence.BuildCloudWorkflowEnvelope(req.Payload)
	if err != nil {
		return bot.WorkflowReply{}, err
	}
	path, err := directConfigPath()
	if err != nil && req.Provider == "grok" {
		return bot.WorkflowReply{}, err
	}
	return bot.WorkflowDraft(ctx, path, req.Provider, req.Model, envelope)
}

func workflowRepoTargets(deliveries []railmark.Delivery) ([]workspace.RepoTarget, []evidence.DeliverySummary) {
	if len(deliveries) == 0 {
		return nil, nil
	}
	targets := make([]workspace.RepoTarget, 0, len(deliveries))
	summaries := make([]evidence.DeliverySummary, 0, len(deliveries))
	for _, d := range deliveries {
		targets = append(targets, workspace.RepoTarget{
			Project: d.ProjectName, Directory: d.Path, Branch: d.Branch, Group: d.Group,
		})
		summaries = append(summaries, evidence.DeliverySummary{
			Project: d.ProjectName, Group: d.Group, Branch: d.Branch,
		})
	}
	return targets, summaries
}
