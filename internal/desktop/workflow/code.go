package workflow

import (
	"context"
	"path/filepath"
	"reflect"
	"strings"

	"railmark/internal/automation"
	"railmark/internal/automation/evidence"
	"railmark/internal/automation/mem0"
	"railmark/internal/automation/workspace"
	"railmark/internal/desktop"
	"railmark/internal/railmark"
)

var changed = desktop.ErrChanged

func (a *Automation) runCode(ctx context.Context, id, directory int64, group, branch, provider string, progress func(string)) (automation.RunResult, error) {
	return withCodeTask(ctx, a, id, directory, group, branch, nil, func(ctx context.Context, location string, task automation.Task) (automation.RunResult, error) {
		return automation.RunCode(ctx, provider, location, task, progress)
	})
}

func withCodeTask[T any](ctx context.Context, a *Automation, id, directory int64, group, branch string, req *WorkflowTarget, run func(context.Context, string, automation.Task) (T, error)) (T, error) {
	var zero T
	spaceKey := ""
	if req != nil {
		spaceKey = req.SpaceKey
	}
	ctx, cleanup, sess, err := a.desk.Spaces.EnterLocal(ctx, spaceKey, req != nil)
	if err != nil {
		return zero, err
	}
	defer cleanup()
	team, key, profileID, dir, store := sess.Team, sess.Key, sess.Profile, sess.Dir, sess.Store
	read := func(ctx context.Context) (railmark.CodeSnapshot, error) {
		if ctx.Err() != nil {
			return railmark.CodeSnapshot{}, ctx.Err()
		}
		return store.CodeSnapshot(ctx, team, key, id, directory, group, branch)
	}
	first, err := read(ctx)
	if err != nil {
		return zero, err
	}
	guard := func(ctx context.Context) error {
		next, err := read(ctx)
		if err != nil || !reflect.DeepEqual(next, first) {
			return changed
		}
		return ctx.Err()
	}
	r, d := first.Requirement, first.Delivery
	task := automation.Task{History: first.History, Title: r.Title, Background: r.Background, Scope: r.Scope, Acceptance: r.Acceptance,
		Project: d.ProjectName, Directory: d.Path, Branch: d.Branch, Group: d.Group,
		RequirementID: r.ID, Items: append([]evidence.Item(nil), first.Items...), Check: guard}
	loadCodeSettings(dir).configure(&task, mem0.Adapter{Team: team, Space: key, Profile: profileID, Dir: dir, Retired: store.CodeTargetRetired})
	if req != nil {
		if err := first.CheckWorkflow(req.Snapshot, req.Revision); err != nil {
			return zero, err
		}
		implementation, children, _, err := evidence.ParseLiveSnapshot(first.Snapshot)
		if err != nil {
			return zero, err
		}
		task.Children = children
		task.Workflow = &workspace.WorkOrder{SignedRevision: req.Revision, Implementation: implementation, Target: req.targetID(first), Previous: req.Artifact, Model: req.Model, Thinking: req.Thinking, Context: strings.TrimSpace(req.Context)}
		task.Workflow.AllowExisting = req.AllowExisting
	}
	return run(ctx, filepath.Join(dir, "automation"), task)
}
