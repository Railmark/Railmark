package main

import (
	"context"
	"errors"
	"sync"

	"railmark/internal/gitops"
	"railmark/internal/railmark"
	"railmark/lib/i18n"
)

type GitBinding struct {
	ProjectID   int64  `json:"projectId"`
	DirectoryID int64  `json:"directoryId"`
	Identity    string `json:"identity"`
}

type GitReview struct {
	Token    string               `json:"token"`
	Snapshot railmark.GitSnapshot `json:"snapshot"`
}

type GitChange struct {
	Kind  string `json:"kind"`
	Ref   string `json:"ref"`
	Name  string `json:"name"`
	Force bool   `json:"force"`
}

type reviewed struct {
	abortOp, abortIssue                                            string
	identity                                                       gitops.Identity
	commitTree                                                     string
	profile                                                        string
	delivery                                                       *DeliveryContext
	push                                                           *pushIntent
	scope, path, hash, branch, head, upstream, base, confirmDelete string
	space                                                          int64
	cloud                                                          bool
	target                                                         GitBinding
}

type gitGuard struct {
	mu       sync.Mutex
	scope    string
	space    int64
	cloud    bool
	bindings map[int64]GitBinding
	tickets  map[string]reviewed
	watchers map[*cloudWatch]bool
	writing  bool
	locker   gitops.Locker
}

func (g *GitOps) LocalRepositories(ctx context.Context) ([]railmark.Repository, error) {
	db, err := g.desk.space(1)
	if err != nil {
		return nil, i18n.Display(err)
	}
	return i18n.Result(db.Repositories(ctx))
}

// A workspace switch or a changed binding revokes previously displayed actions.
// No absolute paths or local IDs are sent to the team database.
func (g *GitOps) ConfigureGit(scope string, space int64, cloud bool, bindings []GitBinding) error {
	if cloud && space != 1 {
		return i18n.Display(i18n.New("云端仅可桥接个人本地库"))
	}
	if scope != "" {
		if _, err := g.desk.space(space); err != nil {
			return i18n.Display(err)
		}
	}
	s := g.gitGuard()
	s.mu.Lock()
	prevScope, prevCloud := s.scope, s.cloud
	s.scope, s.space, s.cloud = scope, space, cloud
	s.bindings = make(map[int64]GitBinding, len(bindings))
	for _, b := range bindings {
		if b.ProjectID > 0 && b.DirectoryID > 0 && b.Identity != "" {
			s.bindings[b.ProjectID] = b
		}
	}
	for id, v := range s.tickets {
		if !s.valid(v) {
			delete(s.tickets, id)
		}
	}
	var cancels []context.CancelFunc
	for w := range s.watchers {
		if !s.matchesCloudWatch(w) {
			cancels = append(cancels, w.cancel)
			delete(s.watchers, w)
		}
	}
	s.mu.Unlock()
	if !cloud || scope == "" {
		g.desk.spaces.cloudAuth.clear()
	} else {
		g.desk.spaces.cloudAuth.clearIfMismatch(scope)
	}
	if prevCloud && prevScope != "" && (!cloud || prevScope != scope) {
		g.desk.spaces.jobs.cancelScope(prevScope)
	}
	for _, cancel := range cancels {
		cancel()
	}
	return nil
}

func (s *gitGuard) valid(v reviewed) bool {
	return s.scope != "" && s.scope == v.scope && s.cloud == v.cloud && s.space == v.space &&
		(!v.cloud || v.target.Identity != "" && s.bindings[v.target.ProjectID] == v.target)
}

var staleGit = i18n.New("仓库、工作区或绑定已变化，请重新检查项目绑定并刷新 Git 面板")

func (g *GitOps) target(ctx context.Context, scope string, projectID, dirID int64, path string) (reviewed, *railmark.Store, error) {
	s := g.gitGuard()
	s.mu.Lock()
	v := reviewed{scope: scope, space: s.space, cloud: s.cloud, path: path, target: GitBinding{ProjectID: projectID, DirectoryID: dirID}}
	if v.cloud {
		v.target.Identity = s.bindings[projectID].Identity
	}
	valid := s.valid(v)
	s.mu.Unlock()
	if !valid {
		return v, nil, staleGit
	}
	g.desk.spaces.mu.Lock()
	v.profile = g.desk.spaces.profile.Key(v.space)
	g.desk.spaces.mu.Unlock()
	store, err := g.desk.space(v.space)
	if err != nil {
		return v, nil, err
	}
	repo, err := store.Repository(ctx, dirID, path)
	if err == nil && repo.Issue != "" {
		return v, nil, errors.New(repo.Issue)
	}
	if err != nil || repo.Identity == "" || repo.Directory.Path != path {
		return v, nil, staleGit
	}
	if v.cloud {
		if repo.Identity != v.target.Identity {
			return v, nil, staleGit
		}
	} else if dirID > 0 && projectID != repo.Directory.ProjectID {
		return v, nil, staleGit
	}
	v.target.Identity = repo.Identity
	return v, store, nil
}

func (g *GitOps) review(ctx context.Context, scope string, projectID, dirID int64, path, base string, delivery *DeliveryContext) (GitReview, error) {
	v, _, err := g.target(ctx, scope, projectID, dirID, path)
	if err != nil {
		return GitReview{}, err
	}
	hash, err := gitops.ReviewHash(ctx, path)
	if err != nil {
		return GitReview{}, err
	}
	snap := gitops.Inspect(ctx, railmark.Directory{ID: dirID, Path: path}, base, true)
	if snap.Issue != "" {
		return GitReview{}, errors.New(snap.Issue)
	}
	fresh, err := gitops.ReviewHash(ctx, path)
	if err != nil || fresh != hash {
		return GitReview{}, staleGit
	}
	v.hash, v.base, v.branch, v.head, v.upstream = hash, base, snap.Branch, snap.Head, snap.Upstream
	s := g.gitGuard()
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.valid(v) {
		return GitReview{}, staleGit
	}
	v.delivery = delivery
	if snap.AbortAllowed {
		v.abortOp = snap.InProgressOp
	}
	v.abortIssue = snap.AbortIssue
	token := s.issue(v)
	return GitReview{Token: token, Snapshot: snap}, nil
}

func (g *GitOps) CheckDelivery(ctx context.Context, scope string, projectID, dirID int64, path, branch, base string) (railmark.DeliveryGit, error) {
	_, _, err := g.target(ctx, scope, projectID, dirID, path)
	if err != nil {
		return railmark.DeliveryGit{}, i18n.Display(err)
	}
	return gitops.InspectDelivery(ctx, railmark.DeliveryGit{DirectoryID: dirID}, path, branch, base), nil
}

func (g *GitOps) CheckConflict(ctx context.Context, token, branch string) (railmark.GitConflictCheck, error) {
	s := g.gitGuard()
	s.mu.Lock()
	v, ok := s.tickets[token]
	s.mu.Unlock()
	if !ok {
		return railmark.GitConflictCheck{}, i18n.Display(staleGit)
	}
	curr, _, err := g.target(ctx, v.scope, v.target.ProjectID, v.target.DirectoryID, v.path)
	if err != nil || curr.target != v.target || curr.profile != v.profile {
		return railmark.GitConflictCheck{}, i18n.Display(staleGit)
	}
	hash, e := gitops.ReviewHash(ctx, v.path)
	if e != nil || hash != v.hash {
		return railmark.GitConflictCheck{}, i18n.Display(staleGit)
	}
	return gitops.CheckMergeConflict(ctx, railmark.Directory{ID: v.target.DirectoryID, Path: v.path}, branch, v.base), nil
}
