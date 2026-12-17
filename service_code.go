package main

import (
	"context"
	"errors"
	"path/filepath"
	"reflect"

	"railmark/internal/automation"
	"railmark/internal/automation/evidence"
	"railmark/internal/automation/mem0"
	"railmark/internal/railmark"
)

var changed = errors.New("本地空间、需求或交付已变化，请刷新后重试")

func (s *localSpaces) stopCode() {
	if s.cancelCode != nil {
		s.cancelCode()
		s.cancelCode = nil
	}
}

func (a *Automation) runCode(ctx context.Context, id, directory int64, group, branch, provider string, progress func(string)) (automation.RunResult, error) {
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
	if !local || store == nil || key == "" || profile.Profile == "" || !filepath.IsAbs(dir) {
		s.mu.Unlock()
		return automation.RunResult{}, changed
	}
	ctx, cancel := context.WithCancel(ctx)
	s.cancelCode = cancel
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
		return automation.RunResult{}, err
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
	return automation.RunCode(ctx, provider, filepath.Join(dir, "automation"), task, progress)
}
