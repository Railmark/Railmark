package workflow

import (
	"context"
)

// CapabilityCenter provides a display-only snapshot and explicit device-bound
// configuration commands. There is deliberately no arbitrary execution action.
func (a *Automation) CapabilityCenter(ctx context.Context, scope, request string) (string, error) {
	return a.capabilities.CapabilityCenter(ctx, scope, request)
}

func (a *Automation) AuthorizeCapabilities(ctx context.Context, scope, request string) (string, error) {
	return a.capabilities.AuthorizeCapabilities(ctx, scope, request)
}

func (a *Automation) CancelCapabilityGrant(token string) error {
	return a.capabilities.CancelCapabilityGrant(token)
}

// CompareCapabilityStatus is an explicit local action. Do not expose either raw provider
// response to the renderer, model, or delivery verifier.
func (a *Automation) CompareCapabilityStatus(ctx context.Context, scope, web string, webRevision int64, database string, dbRevision int64, orderID string) (string, error) {
	return a.capabilities.CompareCapabilityStatus(ctx, scope, web, webRevision, database, dbRevision, orderID)
}
