package agent

import "context"

type onStartKey struct{}

// WithStart distinguishes a process that actually started from a dispatch
// rejected at preflight. Consumers decide whether to aggregate multiple turns.
func WithStart(ctx context.Context, f func()) context.Context {
	return context.WithValue(ctx, onStartKey{}, f)
}

func Started(ctx context.Context) {
	if f, ok := ctx.Value(onStartKey{}).(func()); ok {
		f()
	}
}

type continuationKey struct{}

// WithContinuation gates additional model requests made by a sequential tool
// loop. The caller preauthorizes the first request before entering the engine.
func WithContinuation(ctx context.Context, advance func() error) context.Context {
	return context.WithValue(ctx, continuationKey{}, advance)
}

func Continue(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if advance, ok := ctx.Value(continuationKey{}).(func() error); ok {
		return advance()
	}
	return nil
}
