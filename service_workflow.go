package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"

	"github.com/egoist/mygo"
	"railmark/internal/automation"
	"railmark/internal/automation/agent"
	"railmark/internal/automation/bot"
	"railmark/internal/automation/workspace"
	"railmark/internal/railmark"
	"railmark/lib/i18n"
)

type WorkflowDeliveryRef struct {
	ProjectID   int64  `json:"projectId,omitempty"`
	DirectoryID int64  `json:"directoryId"`
	Group       string `json:"group"`
	Branch      string `json:"branch"`
}

type WorkflowDraftRequest struct {
	Mode          string                `json:"mode"`
	SpaceKey      string                `json:"spaceKey"`
	GitScope      string                `json:"gitScope,omitempty"`
	CloudTeamID   int64                 `json:"cloudTeamId,omitempty"`
	JobID         string                `json:"jobId,omitempty"`
	RunID         string                `json:"runId,omitempty"`
	StepID        string                `json:"stepId,omitempty"`
	Epoch         int                   `json:"epoch,omitempty"`
	Round         int                   `json:"round,omitempty"`
	LeaseID       string                `json:"leaseId,omitempty"`
	LeaseToken    string                `json:"leaseToken,omitempty"`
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
	ctx, stopJob, err := a.registerJob(ctx, req.Mode, req.SpaceKey, req.GitScope, req.JobID)
	if err != nil {
		return bot.WorkflowReply{}, i18n.Display(err)
	}
	defer stopJob()
	release, err := a.enterWorkflow(ctx)
	if err != nil {
		return bot.WorkflowReply{}, i18n.Display(err)
	}
	defer release()
	switch req.Mode {
	case "local":
		return i18n.Result(a.runLocalWorkflowDraft(ctx, req))
	case "cloud":
		return i18n.Result(a.runCloudWorkflowDraft(ctx, req))
	default:
		return bot.WorkflowReply{}, i18n.Display(i18n.New("缺少有效的编排上下文模式"))
	}
}

type WorkflowTarget struct {
	EventStageID   string `json:"eventStageId,omitempty"`
	LocalLimit     int    `json:"localLimit,omitempty"`
	AllowExisting  bool   `json:"allowExisting,omitempty"`
	SelfTest       bool   `json:"selfTest,omitempty"`
	Review         bool   `json:"review,omitempty"`
	DiffDigest     string `json:"diffDigest,omitempty"`
	DeliveryDigest string `json:"deliveryDigest,omitempty"`
	BaseCommit     string `json:"baseCommit,omitempty"`
	EventSpaceKey  string `json:"eventSpaceKey,omitempty"`
	EventRunID     string `json:"eventRunId,omitempty"`
	EventActorID   string `json:"eventActorId,omitempty"`
	SessionID      string `json:"sessionId,omitempty"`
	ActorID        string `json:"actorId,omitempty"`
	Stage          string `json:"stage,omitempty"`
	Thinking       string `json:"thinking,omitempty"`
	Mode           string `json:"mode,omitempty"`
	SpaceKey       string `json:"spaceKey"`
	GitScope       string `json:"gitScope,omitempty"`
	CloudTeamID    int64  `json:"cloudTeamId,omitempty"`
	JobID          string `json:"jobId,omitempty"`
	RunID          string `json:"runId,omitempty"`
	StepID         string `json:"stepId,omitempty"`
	Epoch          int    `json:"epoch,omitempty"`
	Round          int    `json:"round,omitempty"`
	LeaseID        string `json:"leaseId,omitempty"`
	LeaseToken     string `json:"leaseToken,omitempty"`
	ProjectID      int64  `json:"projectId,omitempty"`
	ProjectName    string `json:"projectName,omitempty"`
	RequirementID  int64  `json:"requirementId"`
	DirectoryID    int64  `json:"directoryId"`
	Group          string `json:"group"`
	Branch         string `json:"branch"`
	Revision       int64  `json:"revision"`
	Snapshot       string `json:"snapshot"`
	SnapshotHash   string `json:"snapshotHash,omitempty"`
	Artifact       string `json:"artifact"`
	Provider       string `json:"provider"`
	Model          string `json:"model"`
	Context        string `json:"context"`
}

func (req WorkflowTarget) agentRequest() AgentRequest {
	space, run := req.SpaceKey, req.RunID
	if req.EventSpaceKey != "" {
		space = req.EventSpaceKey
	}
	if req.EventRunID != "" {
		run = req.EventRunID
	}
	return AgentRequest{SessionID: req.SessionID, RunID: run, ActorID: req.ActorID, Stage: req.Stage, StageID: req.EventStageID, Engine: req.Provider, SpaceKey: space, subtask: true, LocalLimit: req.LocalLimit, subtaskOwner: req.EventActorID}
}

func (req WorkflowTarget) targetID(c railmark.CodeSnapshot) string {
	raw, _ := json.Marshal([]any{req.SpaceKey, req.RequirementID, req.DirectoryID, req.Group, req.Branch, req.Revision, c.Snapshot, c.Delivery.Path, c.Items})
	return fmt.Sprintf("%x", sha256.Sum256(raw))
}

func (a *Automation) EditWorkflow(ctx context.Context, req WorkflowTarget, progress *mygo.Channel[string]) (automation.RunResult, error) {
	ctx, stopJob, err := a.registerJob(ctx, req.Mode, req.SpaceKey, req.GitScope, req.JobID)
	if err != nil {
		return automation.RunResult{}, i18n.Display(err)
	}
	defer stopJob()
	if req.SessionID != "" {
		meta := req.agentRequest()
		var result automation.RunResult
		_, err := a.agentRound(ctx, meta, nil, func(c context.Context) (string, error) {
			var e error
			result, e = a.editWorkflow(c, req, progress)
			return result.Summary, e
		})
		return i18n.Result(result, err)
	}
	release, err := a.enterWorkflowLimit(ctx, req.LocalLimit)
	if err != nil {
		return automation.RunResult{}, i18n.Display(err)
	}
	defer release()
	return a.editWorkflow(ctx, req, progress)
}

func (a *Automation) editWorkflow(ctx context.Context, req WorkflowTarget, progress *mygo.Channel[string]) (automation.RunResult, error) {
	if req.Mode == "cloud" {
		return i18n.Result(a.editCloudWorkflow(ctx, req, progress))
	}
	if req.Mode != "" && req.Mode != "local" {
		return automation.RunResult{}, i18n.Display(i18n.New("缺少有效的编排上下文模式"))
	}
	if len(req.Context) > 64<<10 || !json.Valid([]byte(req.Context)) {
		return automation.RunResult{}, i18n.Display(i18n.New("编排资料无效或超过 64 KiB"))
	}
	return i18n.Result(withCodeTask(ctx, a, req.RequirementID, req.DirectoryID, req.Group, req.Branch, &req, func(ctx context.Context, location string, task automation.Task) (automation.RunResult, error) {
		return automation.RunCode(ctx, req.Provider, location, task, func(s string) {
			if progress != nil {
				_ = progress.Send(s)
			}
		})
	}))
}

func (a *Automation) VerifyWorkflow(ctx context.Context, req WorkflowTarget, test bool) (workspace.Verification, error) {
	ctx, stopJob, err := a.registerJob(ctx, req.Mode, req.SpaceKey, req.GitScope, req.JobID)
	if err != nil {
		return workspace.Verification{}, i18n.Display(err)
	}
	defer stopJob()
	if req.SessionID != "" {
		var result workspace.Verification
		meta := req.agentRequest()
		meta.verification = true
		_, err := a.agentRound(ctx, meta, nil, func(c context.Context) (string, error) {
			var e error
			result, e = a.verifyWorkflow(c, req, test)
			agent.Send(c, "tool.update", agent.Payload{ToolName: "verify", Summary: result.Report, DiffPreview: result.Diff})
			return result.Status, e
		})
		return i18n.Result(result, err)
	}
	release, err := a.enterWorkflowLimit(ctx, req.LocalLimit)
	if err != nil {
		return workspace.Verification{}, i18n.Display(err)
	}
	defer release()
	return a.verifyWorkflow(ctx, req, test)
}

func (a *Automation) verifyWorkflow(ctx context.Context, req WorkflowTarget, test bool) (workspace.Verification, error) {
	if req.Artifact == "" {
		return workspace.Verification{}, i18n.Display(i18n.New("请选择交付副本"))
	}
	if req.Mode == "cloud" {
		return i18n.Result(a.verifyCloudWorkflow(ctx, req, test))
	}
	if req.Mode != "" && req.Mode != "local" {
		return workspace.Verification{}, i18n.Display(i18n.New("缺少有效的编排上下文模式"))
	}
	return i18n.Result(withCodeTask(ctx, a, req.RequirementID, req.DirectoryID, req.Group, req.Branch, &req, func(ctx context.Context, location string, task automation.Task) (workspace.Verification, error) {
		return workspace.Verify(ctx, location, task, test)
	}))
}

func (a *Automation) WorkflowRecord(ctx context.Context, spaceKey, key string, revision int64, body, owner string) (railmark.WorkflowRecord, error) {
	s := &a.desk.spaces
	s.mu.Lock()
	defer s.mu.Unlock()
	if spaceKey == "" || s.profile.Key(s.active) != spaceKey || s.stores[s.active] == nil {
		return railmark.WorkflowRecord{}, i18n.Display(changed)
	}
	return i18n.Result(s.stores[s.active].WorkflowRecord(ctx, key, revision, body, owner))
}

// Workflow calls use isolated copies / temporary directories. Limit concurrent
// CLI cost and keep unrelated standalone commands exclusive.
func (a *Automation) enterWorkflow(ctx context.Context) (func(), error) {
	return a.enterWorkflowLimit(ctx, 2)
}

func (a *Automation) enterWorkflowLimit(ctx context.Context, limit int) (func(), error) {
	if limit == 0 {
		limit = 2
	}
	if limit != 1 && limit != 2 {
		return nil, i18n.New("并发上限无效")
	}
	if err := reserveExecution(ctx, limit); err != nil {
		return nil, err
	}
	a.busy.RLock()
	release := func() { a.busy.RUnlock(); releaseExecution(limit) }
	if ctx.Err() != nil {
		release()
		return nil, ctx.Err()
	}
	return release, nil
}
