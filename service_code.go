package main

import (
	"context"
	"errors"
	"path/filepath"
	"reflect"
	"strings"

	"railmark/internal/automation"
	"railmark/internal/automation/evidence"
	"railmark/internal/automation/mem0"
	"railmark/internal/automation/workspace"
	"railmark/internal/railmark"
)

var changed = errors.New("本地空间、需求或交付已变化，请刷新后重试")

func (s *localSpaces) stopCode() {
	for cancel := range s.cancelCode {
		(*cancel)()
		delete(s.cancelCode, cancel)
	}
}

func (a *Automation) runCode(ctx context.Context, id, directory int64, group, branch, provider string, progress func(string)) (automation.RunResult, error) {
	return withCodeTask(ctx, a, id, directory, group, branch, nil, func(ctx context.Context, location string, task automation.Task) (automation.RunResult, error) {
		return automation.RunCode(ctx, provider, location, task, progress)
	})
}

func withCodeTask[T any](ctx context.Context, a *Automation, id, directory int64, group, branch string, req *WorkflowTarget, run func(context.Context, string, automation.Task) (T, error)) (T, error) {
	var zero T
	s := &a.desk.spaces
	s.mu.Lock()
	team, profile, dir := s.active, s.profile, s.dir
	key, store := profile.Key(team), s.stores[team]
	local := false
	for _, t := range profile.Teams {
		if t.ID == team && t.Source == "local" && (t.Role == "owner" || t.Role == "admin" || t.Role == "member") {
			local = true
		}
	}
	if (req != nil && req.SpaceKey != key) || !local || store == nil || key == "" || profile.Profile == "" || !filepath.IsAbs(dir) {
		s.mu.Unlock()
		return zero, changed
	}
	ctx, cancel := context.WithCancel(ctx)
	if s.cancelCode == nil {
		s.cancelCode = map[*context.CancelFunc]bool{}
	}
	s.cancelCode[&cancel] = true
	defer func() { s.mu.Lock(); delete(s.cancelCode, &cancel); s.mu.Unlock() }()
	s.mu.Unlock()
	defer cancel()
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
	loadCodeSettings(dir).configure(&task, mem0.Adapter{Team: team, Space: key, Profile: profile.Profile, Dir: dir, Retired: store.CodeTargetRetired})
	if req != nil {
		if err := first.CheckWorkflow(req.Snapshot, req.Revision); err != nil {
			return zero, err
		}
		task.Workflow = &workspace.WorkOrder{Implementation: r.Implementation, Target: req.targetID(first), Previous: req.Artifact, Model: req.Model, Context: strings.TrimSpace(req.Context)}
	}
	return run(ctx, filepath.Join(dir, "automation"), task)
}
