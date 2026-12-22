package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/egoist/mygo"
	"railmark/internal/automation"
	"railmark/internal/automation/bot"
	"railmark/internal/automation/workspace"
	"railmark/internal/railmark"
)

type WorkflowDeliveryRef struct {
	DirectoryID int64  `json:"directoryId"`
	Group       string `json:"group"`
	Branch      string `json:"branch"`
}

type WorkflowDraftRequest struct {
	Mode          string                `json:"mode"`
	SpaceKey      string                `json:"spaceKey"`
	RequirementID int64                 `json:"requirementId"`
	Revision      int64                 `json:"revision"`
	Snapshot      string                `json:"snapshot"`
	Targets       []WorkflowDeliveryRef `json:"targets,omitempty"`
	Slot          string                `json:"slot"`
	Expert        string                `json:"expert,omitempty"`
	Provider      string                `json:"provider"`
	Model         string                `json:"model"`
	Payload       string                `json:"payload"`
}

func (a *Automation) WorkflowDraft(ctx context.Context, req WorkflowDraftRequest) (bot.WorkflowReply, error) {
	release, err := a.enterWorkflow(ctx)
	if err != nil {
		return bot.WorkflowReply{}, err
	}
	defer release()
	switch req.Mode {
	case "local":
		return a.runLocalWorkflowDraft(ctx, req)
	case "cloud":
		return a.runCloudWorkflowDraft(ctx, req)
	default:
		return bot.WorkflowReply{}, errors.New("缺少有效的编排上下文模式")
	}
}

type WorkflowTarget struct {
	SpaceKey      string `json:"spaceKey"`
	RequirementID int64  `json:"requirementId"`
	DirectoryID   int64  `json:"directoryId"`
	Group         string `json:"group"`
	Branch        string `json:"branch"`
	Revision      int64  `json:"revision"`
	Snapshot      string `json:"snapshot"`
	Artifact      string `json:"artifact"`
	Provider      string `json:"provider"`
	Model         string `json:"model"`
	Context       string `json:"context"`
}

func (req WorkflowTarget) targetID(c railmark.CodeSnapshot) string {
	raw, _ := json.Marshal([]any{req.SpaceKey, req.RequirementID, req.DirectoryID, req.Group, req.Branch, req.Revision, c.Snapshot, c.Delivery.Path, c.Items})
	return fmt.Sprintf("%x", sha256.Sum256(raw))
}

func (a *Automation) EditWorkflow(ctx context.Context, req WorkflowTarget, progress *mygo.Channel[string]) (automation.RunResult, error) {
	release, err := a.enterWorkflow(ctx)
	if err != nil {
		return automation.RunResult{}, err
	}
	defer release()
	if len(req.Context) > 64<<10 || !json.Valid([]byte(req.Context)) {
		return automation.RunResult{}, errors.New("编排资料无效或超过 64 KiB")
	}
	return withCodeTask(ctx, a, req.RequirementID, req.DirectoryID, req.Group, req.Branch, &req, func(ctx context.Context, location string, task automation.Task) (automation.RunResult, error) {
		return automation.RunCode(ctx, req.Provider, location, task, func(s string) {
			if progress != nil {
				_ = progress.Send(s)
			}
		})
	})
}

func (a *Automation) VerifyWorkflow(ctx context.Context, req WorkflowTarget, test bool) (workspace.Verification, error) {
	release, err := a.enterWorkflow(ctx)
	if err != nil {
		return workspace.Verification{}, err
	}
	defer release()
	if req.Artifact == "" {
		return workspace.Verification{}, errors.New("请选择交付副本")
	}
	return withCodeTask(ctx, a, req.RequirementID, req.DirectoryID, req.Group, req.Branch, &req, func(ctx context.Context, location string, task automation.Task) (workspace.Verification, error) {
		return workspace.Verify(ctx, location, task, test)
	})
}

func (a *Automation) WorkflowRecord(ctx context.Context, spaceKey, key string, revision int64, body, owner string) (railmark.WorkflowRecord, error) {
	s := &a.desk.spaces
	s.mu.Lock()
	defer s.mu.Unlock()
	if spaceKey == "" || s.profile.Key(s.active) != spaceKey || s.stores[s.active] == nil {
		return railmark.WorkflowRecord{}, changed
	}
	return s.stores[s.active].WorkflowRecord(ctx, key, revision, body, owner)
}

// Workflow calls use isolated copies / temporary directories. Limit concurrent
// CLI cost and keep unrelated standalone commands exclusive.
var workflowSlots = make(chan struct{}, 2)

func (a *Automation) enterWorkflow(ctx context.Context) (func(), error) {
	select {
	case workflowSlots <- struct{}{}:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	a.busy.RLock()
	release := func() { a.busy.RUnlock(); <-workflowSlots }
	if ctx.Err() != nil {
		release()
		return nil, ctx.Err()
	}
	return release, nil
}
