package main

import (
	"context"

	"railmark/internal/railmark"
)

// Tracker 放交付核对、Linear 流转、扩展 Git 操作与删除类接口，单独生成 lib/mygo-tracker.ts，避免 lib/mygo.ts 超过单文件行数上限。
type Tracker struct {
	desk *Desk
}

func (t *Tracker) DeliveryGit(ctx context.Context, versionID int64) ([]railmark.DeliveryGit, error) {
	return t.desk.store.DeliveryGit(ctx, versionID)
}

func (t *Tracker) DeleteRequirement(ctx context.Context, id int64, logCount, deliveryCount int) error {
	return t.desk.store.DeleteRequirement(ctx, id, logCount, deliveryCount)
}

func (t *Tracker) RemoveDirectory(ctx context.Context, id int64) error {
	return t.desk.store.RemoveDirectory(ctx, id)
}

func (t *Tracker) RemoveProject(ctx context.Context, id int64) error {
	return t.desk.store.RemoveProject(ctx, id)
}

// ReorderProjects 保存本地项目列表的自定义顺序，ids 需包含全部项目。
func (t *Tracker) ReorderProjects(ctx context.Context, ids []int64) error {
	_, err := t.desk.store.ReorderProjects(ctx, ids)
	return err
}

func (t *Tracker) UpdateVersionHealth(ctx context.Context, id int64, health string) (railmark.Workspace, error) {
	return t.desk.store.UpdateVersionHealth(ctx, id, health)
}

func (t *Tracker) QuickCreateSubIssue(ctx context.Context, parentID int64, title, priority, assignee string) (railmark.Workspace, error) {
	return t.desk.store.QuickCreateSubIssue(ctx, parentID, title, priority, assignee)
}

func (t *Tracker) MoveRequirementState(ctx context.Context, id int64, state string, sortOrder int64) (railmark.Workspace, error) {
	return t.desk.store.MoveRequirementState(ctx, id, state, sortOrder)
}

func (t *Tracker) UpdateRequirementMeta(ctx context.Context, id int64, input railmark.RequirementMetaInput) (railmark.Workspace, error) {
	return t.desk.store.UpdateRequirementMeta(ctx, id, input)
}

func (t *Tracker) GitBranches(ctx context.Context, directoryID int64, path string) ([]railmark.GitBranch, error) {
	return t.desk.store.GitBranches(ctx, directoryID, path)
}

func (t *Tracker) CreateGitBranch(ctx context.Context, directoryID int64, path, name, startRef string) error {
	return t.desk.store.CreateGitBranch(ctx, directoryID, path, name, startRef)
}

func (t *Tracker) GitCommitFiles(ctx context.Context, directoryID int64, hash string) (railmark.GitCommitFiles, error) {
	dir, err := t.desk.store.Directory(ctx, directoryID)
	if err != nil {
		return railmark.GitCommitFiles{}, err
	}
	return railmark.ReadGitCommitFiles(ctx, dir, hash)
}

func (t *Tracker) GitFilePatch(ctx context.Context, directoryID int64, hash string, index int) (railmark.GitFilePatch, error) {
	dir, err := t.desk.store.Directory(ctx, directoryID)
	if err != nil {
		return railmark.GitFilePatch{}, err
	}
	return railmark.ReadGitFilePatch(ctx, dir, hash, index)
}

func (t *Tracker) CreateAndCheckoutBranch(ctx context.Context, directoryID int64, branch, baseBranch string) error {
	return t.desk.store.CreateAndCheckoutBranch(ctx, directoryID, branch, baseBranch)
}

func (t *Tracker) PushGitBranch(ctx context.Context, directoryID int64, branch, pushTarget string) error {
	return t.desk.store.PushGitBranch(ctx, directoryID, branch, pushTarget)
}

func (t *Tracker) CheckMergeConflict(ctx context.Context, directoryID int64, branch, baseBranch string) (railmark.GitConflictCheck, error) {
	return t.desk.store.CheckMergeConflict(ctx, directoryID, branch, baseBranch)
}

func (t *Tracker) BuildRequirementSummary(ctx context.Context, requirementID int64) (railmark.GitDeliverySummary, error) {
	return t.desk.store.BuildRequirementSummary(ctx, requirementID)
}

func (t *Tracker) InspectProjectDirectory(ctx context.Context, path string) (railmark.ProjectImportPreview, error) {
	return t.desk.store.InspectProjectDirectory(ctx, path)
}

func (t *Tracker) ImportProjectWithSettings(ctx context.Context, input railmark.ImportProjectInput) (railmark.Directory, error) {
	return t.desk.store.ImportProjectWithSettings(ctx, input)
}

func (t *Tracker) BatchImportProjects(ctx context.Context, items []railmark.ImportProjectInput) ([]railmark.Directory, error) {
	return t.desk.store.BatchImportProjects(ctx, items)
}

func (t *Tracker) SaveProjectSettings(ctx context.Context, id int64, input railmark.ProjectSettingsInput) error {
	return t.desk.store.SaveProjectSettings(ctx, id, input)
}
