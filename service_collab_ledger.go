package main

import (
	"context"

	"railmark/lib/i18n"
)

func (a *Automation) CollabLedger(ctx context.Context, spaceKey string, teamID int64, request string) (string, error) {
	s := &a.desk.spaces
	s.mu.Lock()
	defer s.mu.Unlock()
	if teamID != s.active || spaceKey == "" || s.profile.Key(teamID) != spaceKey || s.stores[teamID] == nil {
		return "", i18n.Display(changed)
	}
	return i18n.Result(s.stores[teamID].CollabLedger(ctx, request))
}
