package capability

import (
	"context"
	"slices"
	"time"
)

func driverTimeout(id string) time.Duration {
	if id == "playwright" {
		return 50 * time.Second
	}
	if id == "cua-driver" || id == "ego" {
		return 35 * time.Second
	}
	return 10 * time.Second
}

// Called with m.mu held. A disappearing executable must not regain an
// outstanding grant when it reappears under the same name.
func (m *Broker) retireUnavailable() {
	for id := range m.access {
		b, err := m.binding(context.Background(), id)
		adapter := m.providers[b.Provider]
		if err != nil || !adapter.Available || adapter.Provider == nil ||
			!slices.Contains(adapter.Capabilities, b.Capability) || (m.access[id].file != nil && !b.Verified) {
			m.revokeTarget(id)
			delete(m.access, id)
		}
	}
}

// Link cancels pending model and tool requests on expiry or revocation, even
// when the run is blocked waiting for an engine to finish streaming.
func (g *Grant) Link(parent context.Context) (context.Context, func()) {
	ctx, cancel := context.WithCancel(parent)
	stop := context.AfterFunc(g.ctx, cancel)
	return ctx, func() { stop(); cancel() }
}

// Await never holds a resource lease while waiting for the user. Callers must
// still validate the binding and the current ledger before using any result.
func (g *Grant) Await(ctx context.Context) error {
	for {
		g.broker.mu.Lock()
		resumed := g.resume
		g.broker.mu.Unlock()
		if ctx.Err() != nil || g.ctx.Err() != nil {
			return Interrupted
		}
		if resumed == nil {
			return nil
		}
		select {
		case <-ctx.Done():
			return Interrupted
		case <-g.ctx.Done():
			return Interrupted
		case <-resumed:
		}
	}
}
