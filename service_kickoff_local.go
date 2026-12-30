package main

import (
	"context"
	"encoding/json"
	"railmark/internal/automation/workspace"
	"railmark/internal/railmark"
	"railmark/lib/i18n"
	"strings"
)

func (d *Desk) SaveKickoff(ctx context.Context, teamID int64, spaceKey, request, plan string, input railmark.SaveRequirementInput) (int64, error) {
	s := &d.spaces
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.active != teamID || spaceKey == "" || s.profile.Key(teamID) != spaceKey || s.stores[teamID] == nil || request == "" {
		return 0, i18n.Display(staleGit)
	}
	for _, link := range input.Projects {
		if link.DirectoryID <= 0 {
			return 0, i18n.Display(staleGit)
		}
	}
	return i18n.Result(s.stores[teamID].SaveKickoff(ctx, input, request, plan))
}

// Only local registered branches. Cloud access still requires a signed grant,
// never resolve a cloud issue against a same-numbered local record.
func (g *GitOps) KickoffEvidence(ctx context.Context, scope string, project, dir int64, path string, req int64, group, branch, term, expected string) (string, error) {
	if dir <= 0 || project <= 0 || req < 0 || strings.TrimSpace(branch) == "" {
		return "", i18n.Display(staleGit)
	}
	first, db, e := g.target(ctx, scope, project, dir, path)
	if e != nil || first.cloud {
		return "", i18n.Display(staleGit)
	}
	check := func() bool {
		if req == 0 {
			return true
		}
		current, _, _, _, err := db.DeliveryBinding(ctx, req, project, dir, group)
		return err == nil && current == branch
	}
	if !check() {
		return "", i18n.Display(staleGit)
	}
	proof, err := workspace.KickoffLookup(ctx, path, branch, term, expected)
	if err != nil {
		return "", i18n.Display(err)
	}
	after, store, err := g.target(ctx, scope, project, dir, path)
	if err != nil || store != db || after.cloud || after.profile != first.profile || after.target != first.target || !check() {
		return "", i18n.Display(staleGit)
	}
	raw, err := json.Marshal(proof)
	return string(raw), err
}
