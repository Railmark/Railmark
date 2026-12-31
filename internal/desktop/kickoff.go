package desktop

import (
	"context"

	"railmark/internal/railmark"
	"railmark/lib/i18n"
)

func (d *Desk) SaveKickoff(ctx context.Context, teamID int64, spaceKey, request, plan string, input railmark.SaveRequirementInput) (int64, error) {
	s := &d.Spaces
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.active != teamID || spaceKey == "" || s.profile.Key(teamID) != spaceKey || s.stores[teamID] == nil || request == "" {
		return 0, i18n.Display(ErrStaleGit)
	}
	for _, link := range input.Projects {
		if link.DirectoryID <= 0 {
			return 0, i18n.Display(ErrStaleGit)
		}
	}
	return i18n.Result(s.stores[teamID].SaveKickoff(ctx, input, request, plan))
}
