package main

import (
	"context"

	"errors"
	"railmark/internal/gitops"
	"railmark/internal/railmark"
	"strings"
	"sync"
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
	writing  bool
	locker   gitops.Locker
}

func (g *GitOps) LocalRepositories(ctx context.Context) ([]railmark.Repository, error) {
	db, err := g.desk.space(1)
	if err != nil {
		return nil, err
	}
	return db.Repositories(ctx)
}

// A workspace switch or a changed binding revokes previously displayed actions.
// No absolute paths or local IDs are sent to the team database.
func (g *GitOps) ConfigureGit(scope string, space int64, cloud bool, bindings []GitBinding) error {
	s := &g.guard
	s.mu.Lock()
	defer s.mu.Unlock()
	if cloud && space != 1 {
		return errors.New("云端仅可桥接个人本地库")
	}
	if scope != "" {
		if _, err := g.desk.space(space); err != nil {
			return err
		}
	}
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
	return nil
}

func (s *gitGuard) valid(v reviewed) bool {
	return s.scope != "" && s.scope == v.scope && s.cloud == v.cloud && s.space == v.space &&
		(!v.cloud || v.target.Identity != "" && s.bindings[v.target.ProjectID] == v.target)
}

var staleGit = errors.New("仓库、工作区或绑定已变化，请重新检查项目绑定并刷新 Git 面板")

func (g *GitOps) target(ctx context.Context, scope string, projectID, dirID int64, path string) (reviewed, *railmark.Store, error) {
	s := &g.guard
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
	s := &g.guard
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.valid(v) {
		return GitReview{}, staleGit
	}
	v.delivery = delivery
	token := s.issue(v)
	return GitReview{Token: token, Snapshot: snap}, nil
}

// Every mutating MyGo call consumes a single reviewed state. The mutex also
// covers other worktrees of the same repository (shared refs and stash).
func (g *GitOps) ApplyGit(ctx context.Context, token string, c GitChange) (string, error) {
	s := &g.guard
	s.mu.Lock()
	v, ok := s.tickets[token]
	delete(s.tickets, token)
	if !ok || !s.valid(v) || (v.push != nil) != (c.Kind == "push") {
		s.mu.Unlock()
		return "", staleGit
	}
	if c.Force && (c.Kind != "delete" || v.confirmDelete == "" || v.confirmDelete != c.Ref) {
		s.mu.Unlock()
		return "", errors.New("请先核对未合并分支并明确确认删除")
	}
	if s.writing {
		s.mu.Unlock()
		return "", errors.New("已有 Git 操作进行中，请稍后刷新")
	}
	s.writing = true
	s.mu.Unlock()
	defer func() { s.mu.Lock(); s.writing = false; s.mu.Unlock() }()

	b := v.target
	current, store, err := g.target(ctx, v.scope, b.ProjectID, b.DirectoryID, v.path)
	if err != nil || current.target != b || current.profile != v.profile {
		return "", staleGit
	}
	path, id := v.path, b.DirectoryID
	live := gitops.Inspect(ctx, railmark.Directory{ID: id, Path: path}, "", false)
	if live.Issue != "" || live.Branch != v.branch || live.Head != v.head || live.Upstream != v.upstream {
		return "", staleGit
	}
	if c.Kind != "abort" && c.Kind != "stash" {
		if err = gitops.CheckOperationState(ctx, path, live); err != nil {
			return "", err
		}
		if live.Untracked > 0 && c.Kind != "fetch" {
			return "", errors.New("存在未跟踪文件，请先保存或暂存后再试")
		}
	}
	if err = gitops.VerifyOrigin(ctx, path, c.Kind, v.branch); err != nil {
		return "", err
	}
	hash, err := gitops.ReviewHash(ctx, path)
	if err != nil || v.hash != hash {
		return "", errors.New("分支、引用、工作区或远程配置已变化，请重新核对")
	}
	s.mu.Lock()
	valid := s.valid(v)
	s.mu.Unlock()
	if db, e := g.desk.space(v.space); e != nil || store != db || !valid {
		return "", staleGit
	}
	if id == 0 && c.Kind != "create" {
		return "", staleGit
	}
	// Pin the verified path. Never resolve the integer ID again during execution.
	dir := railmark.Directory{ID: id, Path: path}
	locker := &s.locker
	switch c.Kind {
	case "checkout", "merge", "pull":
		err = gitops.OperateBranchChecked(ctx, dir, locker, c.Kind, c.Ref, v.branch, v.upstream, func() error {
			fresh, db, e := g.target(ctx, v.scope, b.ProjectID, b.DirectoryID, path)
			if e != nil || db != store || fresh.target != b {
				return staleGit
			}
			return gitops.VerifyOrigin(ctx, path, "pull", v.branch)
		})
	case "checkout-remote":
		err = gitops.CheckoutRemoteBranch(ctx, dir, locker, c.Ref)
	case "delete":
		err = gitops.DeleteLocalBranch(ctx, dir, locker, c.Ref, c.Force)
		if err != nil && !c.Force && strings.Contains(err.Error(), "未合并") {
			s.mu.Lock()
			if s.valid(v) {
				v.confirmDelete = c.Ref
				s.tickets[token] = v
			}
			s.mu.Unlock()
		}
	case "abort":
		err = gitops.AbortOperation(ctx, dir, locker, c.Ref)
	case "stash":
		err = gitops.StashPush(ctx, dir, locker, "", true)
	case "pop":
		err = gitops.StashPop(ctx, dir, locker, c.Ref)
	case "create":
		err = gitops.CreateBranch(ctx, dir, locker, c.Name, c.Ref)
	case "create-at":
		if !gitops.BranchRefExists(ctx, path, c.Ref) {
			return "", errors.New("请重新选择起点")
		}
		err = gitops.CreateAndCheckoutBranch(ctx, dir, locker, c.Name, c.Ref)
	case "create-switch":
		err = gitops.CreateAndCheckoutBranch(ctx, dir, locker, c.Name, v.base)
	case "push":
		err = v.executePush(ctx, store, dir, locker, c)
	case "fetch":
		return gitops.FetchDirectory(ctx, dir, locker).Error, nil
	default:
		err = errors.New("不支持的 Git 操作")
	}
	return "", err
}

func (g *GitOps) CheckDelivery(ctx context.Context, scope string, projectID, dirID int64, path, branch, base string) (railmark.DeliveryGit, error) {
	_, _, err := g.target(ctx, scope, projectID, dirID, path)
	if err != nil {
		return railmark.DeliveryGit{}, err
	}
	return gitops.InspectDelivery(ctx, railmark.DeliveryGit{DirectoryID: dirID}, path, branch, base), nil
}

func (g *GitOps) CheckConflict(ctx context.Context, token, branch string) (railmark.GitConflictCheck, error) {
	s := &g.guard
	s.mu.Lock()
	v, ok := s.tickets[token]
	s.mu.Unlock()
	if !ok {
		return railmark.GitConflictCheck{}, staleGit
	}
	curr, _, err := g.target(ctx, v.scope, v.target.ProjectID, v.target.DirectoryID, v.path)
	if err != nil || curr.target != v.target || curr.profile != v.profile {
		return railmark.GitConflictCheck{}, staleGit
	}
	hash, e := gitops.ReviewHash(ctx, v.path)
	if e != nil || hash != v.hash {
		return railmark.GitConflictCheck{}, staleGit
	}
	return gitops.CheckMergeConflict(ctx, railmark.Directory{ID: v.target.DirectoryID, Path: v.path}, branch, v.base), nil
}
