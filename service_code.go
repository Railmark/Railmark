package main

import (
	"context"
	"path/filepath"
	"reflect"
	"strings"

	"railmark/internal/automation"
	"railmark/internal/automation/evidence"
	"railmark/internal/automation/mem0"
	"railmark/internal/automation/workspace"
	"railmark/internal/railmark"
	"railmark/lib/i18n"
)

var changed = i18n.New("本地空间、需求或交付已变化，请刷新后重试")

func (s *localSpaces) stopCode() {
	for cancel := range s.cancelCode {
		(*cancel)()
		delete(s.cancelCode, cancel)
	}
	s.jobs.cancelAll()
	s.cloudAuth.clear()
}

func (a *Automation) runCode(ctx context.Context, id, directory int64, group, branch, provider string, progress func(string)) (automation.RunResult, error) {
	return withCodeTask(ctx, a, id, directory, group, branch, nil, func(ctx context.Context, location string, task automation.Task) (automation.RunResult, error) {
		return automation.RunCode(ctx, provider, location, task, progress)
	})
}

type localSpaceSession struct {
	team    int64
	key     string
	profile string
	dir     string
	store   *railmark.Store
}

func registerSpaceCancelLocked(ctx context.Context, s *localSpaces) (context.Context, func()) {
	cctx, cancel := context.WithCancel(ctx)
	if s.cancelCode == nil {
		s.cancelCode = map[*context.CancelFunc]bool{}
	}
	s.cancelCode[&cancel] = true
	cleanup := func() {
		cancel()
		s.mu.Lock()
		delete(s.cancelCode, &cancel)
		s.mu.Unlock()
	}
	return cctx, cleanup
}

func registerSpaceCancel(ctx context.Context, s *localSpaces) (context.Context, func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return registerSpaceCancelLocked(ctx, s)
}

func enterLocalSpace(ctx context.Context, a *Automation, spaceKey string, requireSpaceKey bool) (context.Context, func(), localSpaceSession, error) {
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
	if (requireSpaceKey && spaceKey != key) || !local || store == nil || key == "" || profile.Profile == "" || !filepath.IsAbs(dir) {
		s.mu.Unlock()
		return nil, nil, localSpaceSession{}, changed
	}
	cctx, cleanup := registerSpaceCancelLocked(ctx, s)
	s.mu.Unlock()
	return cctx, cleanup, localSpaceSession{team: team, key: key, profile: profile.Profile, dir: dir, store: store}, nil
}

func withCodeTask[T any](ctx context.Context, a *Automation, id, directory int64, group, branch string, req *WorkflowTarget, run func(context.Context, string, automation.Task) (T, error)) (T, error) {
	var zero T
	spaceKey := ""
	if req != nil {
		spaceKey = req.SpaceKey
	}
	ctx, cleanup, sess, err := enterLocalSpace(ctx, a, spaceKey, req != nil)
	if err != nil {
		return zero, err
	}
	defer cleanup()
	team, key, profileID, dir, store := sess.team, sess.key, sess.profile, sess.dir, sess.store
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
