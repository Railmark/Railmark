package railmark

import (
	"context"

	"railmark/internal/gitops"
	"railmark/internal/model"
)

type (
	Version              = model.Version
	VersionPlacement     = model.VersionPlacement
	Project              = model.Project
	Directory            = model.Directory
	DirectoryPreview     = model.DirectoryPreview
	ScannedRepoPreview   = model.ScannedRepoPreview
	ProjectImportPreview = model.ProjectImportPreview
	ProjectSettingsInput = model.ProjectSettingsInput
	ImportProjectInput   = model.ImportProjectInput
	Requirement          = model.Requirement
	Delivery             = model.Delivery
	SaveRequirementInput = model.SaveRequirementInput
	RequirementMetaInput = model.RequirementMetaInput
	ProjectLink          = model.ProjectLink
	LogEntry             = model.LogEntry
	Workspace            = model.Workspace
	GitSnapshot          = model.GitSnapshot
	DeliveryGit          = model.DeliveryGit
	GitCommit            = model.GitCommit
	GitBranch            = model.GitBranch
	GitHistory           = model.GitHistory
	GitComparison        = model.GitComparison
	GitChangedFile       = model.GitChangedFile
	GitCommitFiles       = model.GitCommitFiles
	GitFilePatch         = model.GitFilePatch
	GitWorktreeFile      = model.GitWorktreeFile
	GitStashEntry        = model.GitStashEntry
	GitBatchFetchResult  = model.GitBatchFetchResult
	GitConflictCheck     = model.GitConflictCheck
	GitDeliverySummary   = model.GitDeliverySummary
)

func URLAllowed(value string) bool {
	return model.URLAllowed(value)
}

func InspectGit(ctx context.Context, d Directory, base string, details bool) GitSnapshot {
	return gitops.Inspect(ctx, d, base, details)
}

func ReadGitHistory(ctx context.Context, d Directory, ref, base string) (GitHistory, error) {
	return gitops.ReadHistory(ctx, d, ref, base)
}

func ReadGitHistoryPage(ctx context.Context, d Directory, head, exclude string, offset int) (GitHistory, error) {
	return gitops.ReadHistoryPage(ctx, d, head, exclude, offset)
}

func ReadGitCommitFiles(ctx context.Context, d Directory, hash string) (GitCommitFiles, error) {
	return gitops.ReadCommitFiles(ctx, d, hash)
}

func ReadGitFilePatch(ctx context.Context, d Directory, hash string, index int) (GitFilePatch, error) {
	return gitops.ReadFilePatch(ctx, d, hash, index)
}

func ReadWorktreeFiles(ctx context.Context, d Directory) ([]GitWorktreeFile, error) {
	return gitops.ReadWorktreeFiles(ctx, d)
}

func ReadWorktreeFilePatch(ctx context.Context, d Directory, filePath string, untracked, staged bool) (GitFilePatch, error) {
	return gitops.ReadWorktreeFilePatch(ctx, d, filePath, untracked, staged)
}
