package main

import (
	"context"
	"errors"
	"path/filepath"

	"railmark/internal/railmark"
)

type cloudWatch struct {
	scope   string
	binding GitBinding
	cancel  context.CancelFunc
}

type verifiedCloudRepo struct {
	binding  GitBinding
	repo     railmark.Repository
	profile  string
	dir      string
	spaceKey string
}

func (s *gitGuard) matchesCloudScope(scope string) bool {
	return s.scope != "" && s.scope == scope && s.cloud && s.space == 1
}

func (s *gitGuard) matchesCloud(scope string, b GitBinding) bool {
	return s.matchesCloudScope(scope) &&
		b.ProjectID > 0 && b.DirectoryID > 0 && b.Identity != "" && s.bindings[b.ProjectID] == b
}

func (s *gitGuard) matchesCloudWatch(w *cloudWatch) bool {
	if w.binding.ProjectID == 0 {
		return s.matchesCloudScope(w.scope)
	}
	return s.matchesCloud(w.scope, w.binding)
}

func (s *gitGuard) addCloudWatch(ctx context.Context, scope string, b GitBinding) (context.Context, func()) {
	cctx, cancel := context.WithCancel(ctx)
	w := &cloudWatch{scope: scope, binding: b, cancel: cancel}
	if s.watchers == nil {
		s.watchers = map[*cloudWatch]bool{}
	}
	s.watchers[w] = true
	cleanup := func() {
		cancel()
		s.mu.Lock()
		delete(s.watchers, w)
		s.mu.Unlock()
	}
	return cctx, cleanup
}

func (s *gitGuard) registerCloudScopeCancel(ctx context.Context, scope string) (context.Context, func(), error) {
	s.mu.Lock()
	if !s.matchesCloudScope(scope) {
		s.mu.Unlock()
		return nil, nil, staleGit
	}
	cctx, cleanup := s.addCloudWatch(ctx, scope, GitBinding{})
	s.mu.Unlock()
	return cctx, cleanup, nil
}

func (s *gitGuard) registerCloudCancel(ctx context.Context, scope string, b GitBinding) (context.Context, func(), error) {
	s.mu.Lock()
	if !s.matchesCloud(scope, b) {
		s.mu.Unlock()
		return nil, nil, staleGit
	}
	cctx, cleanup := s.addCloudWatch(ctx, scope, b)
	s.mu.Unlock()
	return cctx, cleanup, nil
}

func (d *Desk) verifyCloudBinding(ctx context.Context, scope string, projectID, directoryID int64) (verifiedCloudRepo, error) {
	var zero verifiedCloudRepo
	if scope == "" || projectID <= 0 || directoryID <= 0 {
		return zero, staleGit
	}
	g := &d.spaces.git
	g.mu.Lock()
	b := g.bindings[projectID]
	ok := g.matchesCloudScope(scope) && b.ProjectID == projectID && b.DirectoryID == directoryID && b.Identity != ""
	g.mu.Unlock()
	if !ok {
		return zero, staleGit
	}
	d.spaces.mu.Lock()
	active, store, profile, dir := d.spaces.active, d.spaces.stores[1], d.spaces.profile.Profile, d.spaces.dir
	spaceKey := d.spaces.profile.Key(1)
	d.spaces.mu.Unlock()
	if active != 1 || store == nil || profile == "" || !filepath.IsAbs(dir) {
		return zero, staleGit
	}
	repo, err := store.Repository(ctx, directoryID, "")
	if err == nil && repo.Issue != "" {
		return zero, errors.New(repo.Issue)
	}
	if err != nil || repo.Directory.ID != directoryID || !filepath.IsAbs(repo.Directory.Path) || repo.Identity == "" || repo.Identity != b.Identity {
		return zero, staleGit
	}
	g.mu.Lock()
	stillValid := g.matchesCloud(scope, b)
	g.mu.Unlock()
	if !stillValid {
		return zero, staleGit
	}
	return verifiedCloudRepo{binding: b, repo: repo, profile: profile, dir: dir, spaceKey: spaceKey}, nil
}
