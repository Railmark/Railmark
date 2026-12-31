package desktop

import (
	"context"

	"railmark/internal/railmark"
	"railmark/lib/i18n"
)

// Tracker 放交付核对、Linear 流转、扩展 Git 操作与删除类接口，单独生成 lib/mygo-tracker.ts，避免 lib/mygo.ts 超过单文件行数上限。
type Tracker struct {
	desk *Desk
}

func NewTracker(d *Desk) *Tracker {
	return &Tracker{desk: d}
}

func (t *Tracker) DeliveryGit(ctx context.Context, versionID int64) ([]railmark.DeliveryGit, error) {
	return i18n.Result(t.desk.Spaces.Current().DeliveryGit(ctx, versionID))
}

func (t *Tracker) DeleteRequirement(ctx context.Context, teamID, id int64, logCount, deliveryCount int, expectedRevision int64) error {
	store, err := t.desk.Spaces.Space(teamID)
	if err != nil {
		return i18n.Display(err)
	}
	return i18n.Display(store.DeleteRequirement(ctx, id, logCount, deliveryCount, expectedRevision))
}

func (t *Tracker) RemoveDirectory(ctx context.Context, teamID, id int64) error {
	store, err := t.desk.Spaces.Space(teamID)
	if err != nil {
		return i18n.Display(err)
	}
	return i18n.Display(store.RemoveDirectory(ctx, id))
}

func (t *Tracker) RemoveProject(ctx context.Context, teamID, id int64) error {
	store, err := t.desk.Spaces.Space(teamID)
	if err != nil {
		return i18n.Display(err)
	}
	return i18n.Display(store.RemoveProject(ctx, id))
}

// ReorderProjects 保存本地项目列表的自定义顺序，ids 需包含全部项目。
func (t *Tracker) ReorderProjects(ctx context.Context, teamID int64, ids []int64) error {
	store, err := t.desk.Spaces.Space(teamID)
	if err != nil {
		return i18n.Display(err)
	}
	_, err = store.ReorderProjects(ctx, ids)
	return i18n.Display(err)
}

func (t *Tracker) UpdateVersionHealth(ctx context.Context, teamID, id int64, health string, expectedRevision int64) (railmark.Workspace, error) {
	store, err := t.desk.Spaces.Space(teamID)
	if err != nil {
		return railmark.Workspace{}, i18n.Display(err)
	}
	return i18n.Result(store.UpdateVersionHealth(ctx, id, health, expectedRevision))
}

func (t *Tracker) QuickCreateSubIssue(ctx context.Context, teamID, parentID int64, title, priority, assignee string, assigneeActorID, parentRevision int64) (railmark.Workspace, error) {
	store, err := t.desk.Spaces.Space(teamID)
	if err != nil {
		return railmark.Workspace{}, i18n.Display(err)
	}
	return i18n.Result(store.QuickCreateSubIssue(ctx, parentID, title, priority, assignee, assigneeActorID, parentRevision))
}

func (t *Tracker) MoveRequirementState(ctx context.Context, teamID, id int64, state string, sortOrder, expectedRevision int64) (railmark.Workspace, error) {
	store, err := t.desk.Spaces.Space(teamID)
	if err != nil {
		return railmark.Workspace{}, i18n.Display(err)
	}
	return i18n.Result(store.MoveRequirementState(ctx, id, state, sortOrder, expectedRevision))
}

func (t *Tracker) GitBranches(ctx context.Context, directoryID int64, path string) ([]railmark.GitBranch, error) {
	return i18n.Result(t.desk.Spaces.Current().GitBranches(ctx, directoryID, path))
}

func (t *Tracker) BuildRequirementSummary(ctx context.Context, requirementID int64) (railmark.GitDeliverySummary, error) {
	return i18n.Result(t.desk.Spaces.Current().BuildRequirementSummary(ctx, requirementID))
}

func (t *Tracker) InspectProjectDirectory(ctx context.Context, path string) (railmark.ProjectImportPreview, error) {
	return i18n.Result(t.desk.Spaces.Current().InspectProjectDirectory(ctx, path))
}

func (t *Tracker) ImportProjectWithSettings(ctx context.Context, teamID int64, input railmark.ImportProjectInput) (railmark.Directory, error) {
	store, err := t.desk.Spaces.Space(teamID)
	if err != nil {
		return railmark.Directory{}, i18n.Display(err)
	}
	return i18n.Result(store.ImportProjectWithSettings(ctx, input))
}

func (t *Tracker) BatchImportProjects(ctx context.Context, teamID int64, items []railmark.ImportProjectInput) ([]railmark.Directory, error) {
	store, err := t.desk.Spaces.Space(teamID)
	if err != nil {
		return nil, i18n.Display(err)
	}
	return i18n.Result(store.BatchImportProjects(ctx, items))
}

func (t *Tracker) SaveProjectSettings(ctx context.Context, teamID, id int64, input railmark.ProjectSettingsInput) error {
	store, err := t.desk.Spaces.Space(teamID)
	if err != nil {
		return i18n.Display(err)
	}
	return i18n.Display(store.SaveProjectSettings(ctx, id, input))
}
