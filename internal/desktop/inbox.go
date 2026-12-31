package desktop

import (
	"context"

	"railmark/lib/i18n"
)

func (t *Tracker) LocalInbox(ctx context.Context, spaceKey string, teamID, actorID int64, request string) (string, error) {
	s := &t.desk.Spaces
	s.mu.Lock()
	defer s.mu.Unlock()
	if teamID != s.active || spaceKey == "" || s.profile.Key(teamID) != spaceKey || s.stores[teamID] == nil {
		return "", i18n.Display(ErrChanged)
	}
	roster, err := s.profile.Roster(teamID)
	if err != nil {
		return "", i18n.Display(err)
	}
	return i18n.Result(s.stores[teamID].LocalInbox(ctx, roster, actorID, request))
}
