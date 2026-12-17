package main

import (
	"context"

	"railmark/internal/railmark"
)

// GitOps 承载工作区改动预览、Stash、操作中止、分支生命周期与版本批量拉取接口，生成 lib/mygo-git.ts。
type GitOps struct {
	desk *Desk
}

func (g *GitOps) WorktreeFiles(ctx context.Context, directoryID int64) ([]railmark.GitWorktreeFile, error) {
	dir, err := g.desk.current().Directory(ctx, directoryID)
	if err != nil {
		return nil, err
	}
	return railmark.ReadWorktreeFiles(ctx, dir)
}

func (g *GitOps) WorktreeFilePatch(ctx context.Context, directoryID int64, filePath string, untracked, staged bool) (railmark.GitFilePatch, error) {
	dir, err := g.desk.current().Directory(ctx, directoryID)
	if err != nil {
		return railmark.GitFilePatch{}, err
	}
	return railmark.ReadWorktreeFilePatch(ctx, dir, filePath, untracked, staged)
}

func (g *GitOps) ListStashes(ctx context.Context, directoryID int64) ([]railmark.GitStashEntry, error) {
	return g.desk.current().ListStashes(ctx, directoryID)
}

func (g *GitOps) StashPush(ctx context.Context, directoryID int64, message string, includeUntracked bool) error {
	return g.desk.current().StashPush(ctx, directoryID, message, includeUntracked)
}

func (g *GitOps) StashPop(ctx context.Context, directoryID int64, ref string) error {
	return g.desk.current().StashPop(ctx, directoryID, ref)
}

func (g *GitOps) AbortGitOperation(ctx context.Context, directoryID int64, op string) error {
	return g.desk.current().AbortGitOperation(ctx, directoryID, op)
}

func (g *GitOps) CheckoutRemoteBranch(ctx context.Context, directoryID int64, remoteRef string) error {
	return g.desk.current().CheckoutRemoteBranch(ctx, directoryID, remoteRef)
}

func (g *GitOps) DeleteLocalBranch(ctx context.Context, directoryID int64, branch string, force bool) error {
	return g.desk.current().DeleteLocalBranch(ctx, directoryID, branch, force)
}

func (g *GitOps) FetchVersionGit(ctx context.Context, versionID int64) ([]railmark.GitBatchFetchResult, error) {
	return g.desk.current().FetchVersionGit(ctx, versionID)
}

func (g *GitOps) OperateGitBranch(ctx context.Context, directoryID int64, action, ref, branch, upstream string) error {
	return g.desk.current().OperateGitBranch(ctx, directoryID, action, ref, branch, upstream)
}

func (g *GitOps) GitHistory(ctx context.Context, directoryID int64, ref, base string) (railmark.GitHistory, error) {
	dir, err := g.desk.current().Directory(ctx, directoryID)
	if err != nil {
		return railmark.GitHistory{}, err
	}
	return railmark.ReadGitHistory(ctx, dir, ref, base)
}

func (g *GitOps) GitHistoryPage(ctx context.Context, directoryID int64, head, exclude string, offset int) (railmark.GitHistory, error) {
	dir, err := g.desk.current().Directory(ctx, directoryID)
	if err != nil {
		return railmark.GitHistory{}, err
	}
	return railmark.ReadGitHistoryPage(ctx, dir, head, exclude, offset)
}

func (g *GitOps) GitOverview(ctx context.Context, versionID int64) ([]railmark.GitSnapshot, error) {
	return g.desk.current().GitOverview(ctx, versionID)
}

func (g *GitOps) InspectGit(ctx context.Context, directoryID int64, baseBranch string) (railmark.GitSnapshot, error) {
	dir, err := g.desk.current().Directory(ctx, directoryID)
	if err != nil {
		return railmark.GitSnapshot{}, err
	}
	return railmark.InspectGit(ctx, dir, baseBranch, true), nil
}

func (g *GitOps) RefreshGit(ctx context.Context, directoryID int64, baseBranch string) (railmark.GitSnapshot, error) {
	return g.desk.current().RefreshGit(ctx, directoryID, baseBranch)
}

func (g *GitOps) GitCommitFiles(ctx context.Context, directoryID int64, hash string) (railmark.GitCommitFiles, error) {
	dir, err := g.desk.current().Directory(ctx, directoryID)
	if err != nil {
		return railmark.GitCommitFiles{}, err
	}
	return railmark.ReadGitCommitFiles(ctx, dir, hash)
}

func (g *GitOps) GitFilePatch(ctx context.Context, directoryID int64, hash string, index int) (railmark.GitFilePatch, error) {
	dir, err := g.desk.current().Directory(ctx, directoryID)
	if err != nil {
		return railmark.GitFilePatch{}, err
	}
	return railmark.ReadGitFilePatch(ctx, dir, hash, index)
}
