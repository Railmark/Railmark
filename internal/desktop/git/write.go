package git

import (
	"context"
	"errors"
	"strings"

	"railmark/internal/gitops"
	"railmark/internal/railmark"
	"railmark/lib/i18n"
)

// Every mutating MyGo call consumes a single reviewed state. The mutex also
// covers other worktrees of the same repository (shared refs and stash).
func (g *GitOps) ApplyGit(ctx context.Context, token string, c GitChange) (string, error) {
	return i18n.Result(g.write(ctx, token, c, nil, nil))
}

func (g *GitOps) write(ctx context.Context, token string, c GitChange, paths []string, preview *CommitPreview) (string, error) {
	s := &g.Guard
	s.mu.Lock()
	v, ok := s.tickets[token]
	delete(s.tickets, token)
	if !ok || !s.valid(v) || (v.commitTree != "") != (c.Kind == "commit") || (v.push != nil) != (c.Kind == "push") {
		s.mu.Unlock()
		return "", staleGit
	}
	if c.Force && (c.Kind != "delete" || v.confirmDelete == "" || v.confirmDelete != c.Ref) {
		s.mu.Unlock()
		return "", i18n.New("请先核对未合并分支并明确确认删除")
	}
	if s.writing {
		s.mu.Unlock()
		return "", i18n.New("已有 Git 操作进行中，请稍后刷新")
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
	indexAction := c.Kind == "commit" || c.Kind == "review-index" || c.Kind == "stage" || c.Kind == "unstage"
	if indexAction {
		if err = gitops.CheckNoOperation(ctx, path, live); err != nil {
			return "", err
		}
	} else if c.Kind != "abort" && c.Kind != "stash" {
		if err = gitops.CheckOperationState(ctx, path, live); err != nil {
			return "", err
		}
		if live.Untracked > 0 && c.Kind != "fetch" {
			return "", i18n.New("存在未跟踪文件，请先保存或暂存后再试")
		}
	}
	if err = gitops.VerifyOrigin(ctx, path, c.Kind, v.branch); err != nil {
		return "", err
	}
	hash, err := gitops.ReviewHash(ctx, path)
	if err != nil || v.hash != hash {
		return "", i18n.New("分支、引用、工作区或远程配置已变化，请重新核对")
	}
	s.mu.Lock()
	valid := s.valid(v)
	s.mu.Unlock()
	if db, e := g.Desk.Spaces.Space(v.space); e != nil || store != db || !valid {
		return "", staleGit
	}
	if id == 0 && c.Kind != "create" {
		return "", staleGit
	}
	if indexAction {
		return g.indexWrite(ctx, v, c, paths, preview)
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
		if v.abortIssue != "" {
			return "", errors.New(v.abortIssue)
		}
		if v.abortOp == "" || v.abortOp != c.Ref {
			return "", staleGit
		}
		err = gitops.AbortOperation(ctx, dir, locker, c.Ref)
	case "stash":
		err = gitops.StashPush(ctx, dir, locker, "", true)
	case "pop":
		err = gitops.StashPop(ctx, dir, locker, c.Ref)
	case "create":
		err = gitops.CreateBranch(ctx, dir, locker, c.Name, c.Ref)
	case "create-at":
		if !gitops.BranchRefExists(ctx, path, c.Ref) {
			return "", i18n.New("请重新选择起点")
		}
		err = gitops.CreateAndCheckoutBranch(ctx, dir, locker, c.Name, c.Ref)
	case "create-switch":
		err = gitops.CreateAndCheckoutBranch(ctx, dir, locker, c.Name, v.base)
	case "push":
		err = v.executePush(ctx, store, dir, locker, c)
	case "fetch":
		return gitops.FetchDirectory(ctx, dir, locker).Error, nil
	default:
		err = i18n.New("不支持的 Git 操作")
	}
	return "", err
}
