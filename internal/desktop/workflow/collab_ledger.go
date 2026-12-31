package workflow

import (
	"context"
)

func (a *Automation) CollabLedger(ctx context.Context, spaceKey string, teamID int64, request string) (string, error) {
	return a.desk.Spaces.CollabLedger(ctx, spaceKey, teamID, request)
}
