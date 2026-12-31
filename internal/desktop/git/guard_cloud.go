package git

import (
	"context"
	"errors"
	"path/filepath"

	"railmark/internal/desktop/cloud"
	"railmark/internal/railmark"
)

type cloudWatch struct {
	scope   string
	binding GitBinding
	cancel  context.CancelFunc
}

type VerifiedRepo struct {
	Binding      GitBinding
	Repo         railmark.Repository
	Profile, Dir string
}

func (s *Guard) Scope() (bool, string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.cloud, s.scope
}

func (s *Guard) MatchesCloudScope(scope string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.matchesCloudScope(scope)
}

// Keep the scope check and session update atomic with respect to ConfigureGit.
func (s *Guard) BindSession(req cloud.SessionRequest) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.matchesCloudScope(req.GitScope) {
		return "", staleGit
	}
	return s.spaces.Cloud.Replace(req), nil
}

func (s *Guard) matchesCloudScope(scope string) bool {
	return s.scope != "" && s.scope == scope && s.cloud && s.space == 1
}

func (s *Guard) matchesCloud(scope string, b GitBinding) bool {
	return s.matchesCloudScope(scope) &&
		b.ProjectID > 0 && b.DirectoryID > 0 && b.Identity != "" && s.bindings[b.ProjectID] == b
}

func (s *Guard) matchesCloudWatch(w *cloudWatch) bool {
	if w.binding.ProjectID == 0 {
		return s.matchesCloudScope(w.scope)
	}
	return s.matchesCloud(w.scope, w.binding)
}

func (s *Guard) addCloudWatch(ctx context.Context, scope string, b GitBinding) (context.Context, func()) {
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

func (s *Guard) WatchScope(ctx context.Context, scope string) (context.Context, func(), error) {
	s.mu.Lock()
	if !s.matchesCloudScope(scope) {
		s.mu.Unlock()
		return nil, nil, staleGit
	}
	cctx, cleanup := s.addCloudWatch(ctx, scope, GitBinding{})
	s.mu.Unlock()
	return cctx, cleanup, nil
}

func (s *Guard) WatchBinding(ctx context.Context, scope string, b GitBinding) (context.Context, func(), error) {
	s.mu.Lock()
	if !s.matchesCloud(scope, b) {
		s.mu.Unlock()
		return nil, nil, staleGit
	}
	cctx, cleanup := s.addCloudWatch(ctx, scope, b)
	s.mu.Unlock()
	return cctx, cleanup, nil
}

func (g *Guard) VerifyCloudBinding(ctx context.Context, scope string, projectID, directoryID int64) (VerifiedRepo, error) {
	var zero VerifiedRepo
	if scope == "" || projectID <= 0 || directoryID <= 0 {
		return zero, staleGit
	}
	g.mu.Lock()
	b := g.bindings[projectID]
	ok := g.matchesCloudScope(scope) && b.ProjectID == projectID && b.DirectoryID == directoryID && b.Identity != ""
	g.mu.Unlock()
	if !ok {
		return zero, staleGit
	}
	current := g.spaces.Active()
	active, store, profile, dir := current.Team, current.Store, current.Profile, current.Dir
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
	return VerifiedRepo{Binding: b, Repo: repo, Profile: profile, Dir: dir}, nil
}
