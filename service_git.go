package main

import (
	"context"

	"railmark/internal/railmark"
)

// GitOps 承载工作区改动预览、Stash、操作中止、分支生命周期与版本批量拉取接口，生成 lib/mygo-git.ts。
type GitOps struct {
	guard gitGuard
	desk  *Desk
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

func (g *GitOps) InspectGit(ctx context.Context, scope string, projectID, directoryID int64, path string) (railmark.GitSnapshot, error) {
	_, _, err := g.target(ctx, scope, projectID, directoryID, path)
	if err != nil {
		return railmark.GitSnapshot{}, err
	}
	return railmark.InspectGit(ctx, railmark.Directory{ID: directoryID, Path: path}, "", false), nil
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
