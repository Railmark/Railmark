package main

import (
	"context"
	"strings"
	"sync"
	"time"

	"railmark/lib/i18n"
)

const (
	jobTombstoneTTL = 5 * time.Minute
	maxJobTombstone = 512
)

type jobEntry struct {
	cancel context.CancelFunc
}

type jobRegistry struct {
	mu       sync.Mutex
	active   map[string]map[*jobEntry]struct{}
	canceled map[string]time.Time
}

func workflowJobKey(scope, jobID string) string {
	return scope + "\x00" + jobID
}

func (r *jobRegistry) pruneLocked(now time.Time) {
	if len(r.canceled) == 0 {
		return
	}
	for k, exp := range r.canceled {
		if !now.Before(exp) {
			delete(r.canceled, k)
		}
	}
	for len(r.canceled) > maxJobTombstone {
		var oldestKey string
		var oldest time.Time
		first := true
		for k, exp := range r.canceled {
			if first || exp.Before(oldest) {
				oldestKey, oldest, first = k, exp, false
			}
		}
		delete(r.canceled, oldestKey)
	}
}

func (r *jobRegistry) register(ctx context.Context, scope, jobID string) (context.Context, func(), error) {
	if jobID == "" {
		return ctx, func() {}, ctx.Err()
	}
	if scope == "" {
		return ctx, func() {}, i18n.New("缺少任务取消作用域")
	}
	key := workflowJobKey(scope, jobID)
	now := time.Now()
	r.mu.Lock()
	r.pruneLocked(now)
	if exp, ok := r.canceled[key]; ok && now.Before(exp) {
		r.mu.Unlock()
		return ctx, func() {}, context.Canceled
	}
	cctx, cancel := context.WithCancel(ctx)
	entry := &jobEntry{cancel: cancel}
	if r.active == nil {
		r.active = make(map[string]map[*jobEntry]struct{})
	}
	if r.active[key] == nil {
		r.active[key] = make(map[*jobEntry]struct{})
	}
	r.active[key][entry] = struct{}{}
	r.mu.Unlock()
	cleanup := func() {
		cancel()
		r.mu.Lock()
		if set := r.active[key]; set != nil {
			delete(set, entry)
			if len(set) == 0 {
				delete(r.active, key)
			}
		}
		r.mu.Unlock()
	}
	return cctx, cleanup, nil
}

func (r *jobRegistry) cancel(scope, jobID string) int {
	key := workflowJobKey(scope, jobID)
	now := time.Now()
	r.mu.Lock()
	r.pruneLocked(now)
	if r.canceled == nil {
		r.canceled = make(map[string]time.Time)
	}
	r.canceled[key] = now.Add(jobTombstoneTTL)
	var cancels []context.CancelFunc
	if set := r.active[key]; set != nil {
		for entry := range set {
			cancels = append(cancels, entry.cancel)
		}
	}
	r.mu.Unlock()
	for _, fn := range cancels {
		fn()
	}
	return len(cancels)
}

func (r *jobRegistry) cancelScope(scope string) {
	if scope == "" {
		return
	}
	prefix := scope + "\x00"
	r.mu.Lock()
	var cancels []context.CancelFunc
	for key, set := range r.active {
		if !strings.HasPrefix(key, prefix) {
			continue
		}
		for entry := range set {
			cancels = append(cancels, entry.cancel)
		}
	}
	r.mu.Unlock()
	for _, fn := range cancels {
		fn()
	}
}

func (r *jobRegistry) cancelAll() {
	r.mu.Lock()
	var cancels []context.CancelFunc
	for _, set := range r.active {
		for entry := range set {
			cancels = append(cancels, entry.cancel)
		}
	}
	r.mu.Unlock()
	for _, fn := range cancels {
		fn()
	}
}

func (a *Automation) workflowScope(mode, spaceKey, gitScope string) string {
	if mode == "cloud" {
		return gitScope
	}
	return spaceKey
}

func (a *Automation) registerJob(ctx context.Context, mode, spaceKey, gitScope, jobID string) (context.Context, func(), error) {
	if jobID == "" {
		return ctx, func() {}, ctx.Err()
	}
	if a.desk == nil {
		return ctx, func() {}, i18n.New("桌面服务未初始化")
	}
	return a.jobRegistryState().register(ctx, a.workflowScope(mode, spaceKey, gitScope), jobID)
}

// CancelWorkflowJob cancels all in-flight operations (draft, edit, verify, TokenSave,
// and concurrent multi-repo branches) bound to the exact (scope, jobID) pair.
func (a *Automation) CancelWorkflowJob(scope, jobID string) error {
	scope = strings.TrimSpace(scope)
	jobID = strings.TrimSpace(jobID)
	if scope == "" || jobID == "" {
		return i18n.Display(i18n.New("缺少任务取消作用域或任务标识"))
	}
	if a.desk == nil {
		return i18n.Display(i18n.New("桌面服务未初始化"))
	}
	a.jobRegistryState().cancel(scope, jobID)
	return nil
}
