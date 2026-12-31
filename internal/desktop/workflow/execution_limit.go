package workflow

import (
	"context"
	"sync"
)

var executionSlots struct {
	sync.Mutex
	active, single int
	changed        chan struct{}
}

func reserveExecution(ctx context.Context, limit int) error {
	for {
		executionSlots.Lock()
		if executionSlots.single == 0 && executionSlots.active < limit {
			executionSlots.active++
			if limit == 1 {
				executionSlots.single++
			}
			executionSlots.Unlock()
			return nil
		}
		if executionSlots.changed == nil {
			executionSlots.changed = make(chan struct{})
		}
		changed := executionSlots.changed
		executionSlots.Unlock()
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-changed:
		}
	}
}

func releaseExecution(limit int) {
	executionSlots.Lock()
	defer executionSlots.Unlock()
	executionSlots.active--
	if limit == 1 {
		executionSlots.single--
	}
	if executionSlots.changed != nil {
		close(executionSlots.changed)
		executionSlots.changed = nil
	}
}
