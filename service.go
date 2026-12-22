package main

import (
	"context"
	"errors"
	"sync"

	"github.com/egoist/mygo"

	"railmark/internal/railmark"
)

type Desk struct {
	spaces       localSpaces
	appearanceMu sync.Mutex
	appIconMode  string
}

func (d *Desk) Appearance() string {
	return string(mygo.Theme.Source())
}

func (d *Desk) SetAppearance(ctx context.Context, mode string) error {
	d.appearanceMu.Lock()
	if err := d.current().SetAppearance(ctx, mode); err != nil {
		d.appearanceMu.Unlock()
		return err
	}
	d.appearanceMu.Unlock()
	mygo.Theme.SetSource(mygo.ThemeSource(mode))
	d.syncNativeAppIcon()
	return nil
}

func (d *Desk) Workspace(ctx context.Context) (railmark.Workspace, error) {
	return d.current().Workspace(ctx)
}

func (d *Desk) SetProjectGrouping(ctx context.Context, teamID int64, enabled bool) error {
	store, err := d.space(teamID)
	if err != nil {
		return err
	}
	return store.SetProjectGrouping(ctx, enabled)
}

func (d *Desk) SaveVersion(ctx context.Context, teamID int64, input railmark.Version) (int64, error) {
	store, err := d.space(teamID)
	if err != nil {
		return 0, err
	}
	return store.SaveVersion(ctx, input)
}

func (d *Desk) PinVersion(ctx context.Context, teamID, id int64, pinned bool, expectedRevision int64) (railmark.Workspace, error) {
	store, err := d.space(teamID)
	if err != nil {
		return railmark.Workspace{}, err
	}
	return store.PinVersion(ctx, id, pinned, expectedRevision)
}

func (d *Desk) VersionSortMode(ctx context.Context) (string, error) {
	return d.current().VersionSortMode(ctx)
}

func (d *Desk) SetVersionSortMode(ctx context.Context, teamID int64, mode string) error {
	store, err := d.space(teamID)
	if err != nil {
		return err
	}
	return store.SetVersionSortMode(ctx, mode)
}

func (d *Desk) DeleteVersion(ctx context.Context, teamID, id int64, name string, requirementCount int, expectedRevision int64) (railmark.Workspace, error) {
	store, err := d.space(teamID)
	if err != nil {
		return railmark.Workspace{}, err
	}
	return store.DeleteVersion(ctx, id, name, requirementCount, expectedRevision)
}

func (d *Desk) SelectVersion(ctx context.Context, teamID, id int64) error {
	store, err := d.space(teamID)
	if err != nil {
		return err
	}
	return store.SelectVersion(ctx, id)
}

func (d *Desk) SaveRequirement(ctx context.Context, teamID int64, input railmark.SaveRequirementInput) (int64, error) {
	store, err := d.space(teamID)
	if err != nil {
		return 0, err
	}
	return store.SaveRequirement(ctx, input)
}

func (d *Desk) UpdateRequirementState(ctx context.Context, teamID, id int64, state string, expectedRevision int64) (railmark.Workspace, error) {
	store, err := d.space(teamID)
	if err != nil {
		return railmark.Workspace{}, err
	}
	return store.UpdateRequirementState(ctx, id, state, expectedRevision)
}

func (d *Desk) UpdateDeliveryField(ctx context.Context, teamID, id, directoryID int64, group, field, value string, expectedRevision int64) (railmark.Workspace, error) {
	store, err := d.space(teamID)
	if err != nil {
		return railmark.Workspace{}, err
	}
	return store.UpdateDeliveryField(ctx, id, directoryID, group, field, value, expectedRevision)
}

func (d *Desk) Logs(ctx context.Context, teamID, id int64) ([]railmark.LogEntry, error) {
	store, err := d.space(teamID)
	if err != nil {
		return nil, err
	}
	return store.Logs(ctx, id)
}

func (d *Desk) AddNote(ctx context.Context, teamID, id int64, note string) error {
	store, err := d.space(teamID)
	if err != nil {
		return err
	}
	return store.AddNote(ctx, id, note)
}

func (d *Desk) PickDirectory(ctx context.Context) (railmark.DirectoryPreview, error) {
	paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{
		Parent: mygo.CallerWindow(ctx), Title: desktopText("选择本地项目目录", "Choose local project folder"), Directory: true,
	})
	if err != nil || len(paths) == 0 {
		return railmark.DirectoryPreview{}, err
	}
	return d.current().PreviewDirectory(ctx, paths[0])
}

func (d *Desk) ImportProject(ctx context.Context, teamID int64, path string, projectID int64, name string) (railmark.Directory, error) {
	store, err := d.space(teamID)
	if err != nil {
		return railmark.Directory{}, err
	}
	return store.ImportProject(ctx, path, projectID, name)
}

func (d *Desk) RenameProject(ctx context.Context, teamID, id int64, name string) error {
	store, err := d.space(teamID)
	if err != nil {
		return err
	}
	return store.RenameProject(ctx, id, name)
}

func (d *Desk) CopyText(value string) {
	mygo.Clipboard.WriteText(value)
}

func (d *Desk) OpenDirectory(ctx context.Context, directoryID int64) error {
	dir, err := d.current().Directory(ctx, directoryID)
	if err != nil {
		return err
	}
	return mygo.Shell.OpenPath(dir.Path)
}

func (d *Desk) OpenLink(value string) error {
	if !railmark.URLAllowed(value) {
		return errors.New("链接不可用")
	}
	return mygo.Shell.OpenExternal(value)
}
