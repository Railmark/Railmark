package desktop

import (
	"context"

	"railmark/internal/railmark"
	"railmark/lib/i18n"
)

func (s *Spaces) CollabLedger(ctx context.Context, spaceKey string, teamID int64, request string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if teamID != s.active || spaceKey == "" || s.profile.Key(teamID) != spaceKey || s.stores[teamID] == nil {
		return "", i18n.Display(ErrChanged)
	}
	return i18n.Result(s.stores[teamID].CollabLedger(ctx, request))
}

func (s *Spaces) WorkflowRecord(ctx context.Context, spaceKey, key string, revision int64, body, owner string) (railmark.WorkflowRecord, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if spaceKey == "" || s.profile.Key(s.active) != spaceKey || s.stores[s.active] == nil {
		return railmark.WorkflowRecord{}, i18n.Display(ErrChanged)
	}
	return i18n.Result(s.stores[s.active].WorkflowRecord(ctx, key, revision, body, owner))
}
