package desktop

import (
	"context"
	"sync"

	"github.com/egoist/mygo"

	"railmark/internal/automation"
	"railmark/internal/railmark"
	"railmark/lib/i18n"
)

type Desk struct {
	Spaces        Spaces
	icons         Icons
	notifications notificationCenter
	appearanceMu  sync.Mutex
	appIconMode   string
}

func (d *Desk) Appearance() string {
	return string(mygo.Theme.Source())
}

func (d *Desk) SetAppearance(ctx context.Context, mode string) error {
	d.appearanceMu.Lock()
	if err := d.Spaces.Current().SetAppearance(ctx, mode); err != nil {
		d.appearanceMu.Unlock()
		return i18n.Display(err)
	}
	d.appearanceMu.Unlock()
	mygo.Theme.SetSource(mygo.ThemeSource(mode))
	d.syncNativeAppIcon()
	return nil
}

func (d *Desk) Workspace(ctx context.Context) (railmark.Workspace, error) {
	return i18n.Result(d.Spaces.Current().Workspace(ctx))
}

func (d *Desk) SetProjectGrouping(ctx context.Context, teamID int64, enabled bool) error {
	store, err := d.Spaces.Space(teamID)
	if err != nil {
		return i18n.Display(err)
	}
	return i18n.Display(store.SetProjectGrouping(ctx, enabled))
}

func (d *Desk) SaveVersion(ctx context.Context, teamID int64, input railmark.Version) (int64, error) {
	store, err := d.Spaces.Space(teamID)
	if err != nil {
		return 0, i18n.Display(err)
	}
	return i18n.Result(store.SaveVersion(ctx, input))
}

func (d *Desk) PinVersion(ctx context.Context, teamID, id int64, pinned bool, expectedRevision int64) (railmark.Workspace, error) {
	store, err := d.Spaces.Space(teamID)
	if err != nil {
		return railmark.Workspace{}, i18n.Display(err)
	}
	return i18n.Result(store.PinVersion(ctx, id, pinned, expectedRevision))
}

func (d *Desk) VersionSortMode(ctx context.Context) (string, error) {
	return i18n.Result(d.Spaces.Current().VersionSortMode(ctx))
}

func (d *Desk) SetVersionSortMode(ctx context.Context, teamID int64, mode string) error {
	store, err := d.Spaces.Space(teamID)
	if err != nil {
		return i18n.Display(err)
	}
	return i18n.Display(store.SetVersionSortMode(ctx, mode))
}

func (d *Desk) DeleteVersion(ctx context.Context, teamID, id int64, name string, requirementCount int, expectedRevision int64) (railmark.Workspace, error) {
	store, err := d.Spaces.Space(teamID)
	if err != nil {
		return railmark.Workspace{}, i18n.Display(err)
	}
	return i18n.Result(store.DeleteVersion(ctx, id, name, requirementCount, expectedRevision))
}

func (d *Desk) SelectVersion(ctx context.Context, teamID, id int64) error {
	store, err := d.Spaces.Space(teamID)
	if err != nil {
		return i18n.Display(err)
	}
	return i18n.Display(store.SelectVersion(ctx, id))
}

func (d *Desk) SaveRequirement(ctx context.Context, teamID int64, input railmark.SaveRequirementInput) (int64, error) {
	store, err := d.Spaces.Space(teamID)
	if err != nil {
		return 0, i18n.Display(err)
	}
	return i18n.Result(store.SaveRequirement(ctx, input))
}

func (d *Desk) UpdateRequirementState(ctx context.Context, teamID, id int64, state string, expectedRevision int64) (railmark.Workspace, error) {
	store, err := d.Spaces.Space(teamID)
	if err != nil {
		return railmark.Workspace{}, i18n.Display(err)
	}
	return i18n.Result(store.UpdateRequirementState(ctx, id, state, expectedRevision))
}

func (d *Desk) UpdateDeliveryField(ctx context.Context, teamID, id, directoryID int64, group, field, value string, expectedRevision int64) (railmark.Workspace, error) {
	store, err := d.Spaces.Space(teamID)
	if err != nil {
		return railmark.Workspace{}, i18n.Display(err)
	}
	return i18n.Result(store.UpdateDeliveryField(ctx, id, directoryID, group, field, value, expectedRevision))
}

func (d *Desk) Logs(ctx context.Context, teamID, id int64) ([]railmark.LogEntry, error) {
	store, err := d.Spaces.Space(teamID)
	if err != nil {
		return nil, i18n.Display(err)
	}
	return i18n.Result(store.Logs(ctx, id))
}

func (d *Desk) AddNote(ctx context.Context, teamID, id int64, note string) error {
	store, err := d.Spaces.Space(teamID)
	if err != nil {
		return i18n.Display(err)
	}
	return i18n.Display(store.AddNote(ctx, id, note))
}

func (d *Desk) PickDirectory(ctx context.Context) (railmark.DirectoryPreview, error) {
	paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{
		Parent: mygo.CallerWindow(ctx), Title: Text("选择本地项目目录", "Choose local project folder"), Directory: true,
	})
	if err != nil || len(paths) == 0 {
		return railmark.DirectoryPreview{}, i18n.Display(err)
	}
	return i18n.Result(d.Spaces.Current().PreviewDirectory(ctx, paths[0]))
}

func (d *Desk) ImportProject(ctx context.Context, teamID int64, path string, projectID int64, name string) (railmark.Directory, error) {
	store, err := d.Spaces.Space(teamID)
	if err != nil {
		return railmark.Directory{}, i18n.Display(err)
	}
	return i18n.Result(store.ImportProject(ctx, path, projectID, name))
}

func (d *Desk) RenameProject(ctx context.Context, teamID, id int64, name string) error {
	store, err := d.Spaces.Space(teamID)
	if err != nil {
		return i18n.Display(err)
	}
	return i18n.Display(store.RenameProject(ctx, id, name))
}

func (d *Desk) CopyText(value string) {
	mygo.Clipboard.WriteText(value)
}

func (d *Desk) OpenDirectory(ctx context.Context, directoryID int64) error {
	dir, err := d.Spaces.Current().Directory(ctx, directoryID)
	if err != nil {
		return i18n.Display(err)
	}
	return i18n.Display(mygo.Shell.OpenPath(dir.Path))
}

func (d *Desk) OpenLink(value string) error {
	if !railmark.URLAllowed(value) {
		return i18n.Display(i18n.New("链接不可用"))
	}
	return i18n.Display(mygo.Shell.OpenExternal(value))
}

func (d *Desk) SearchSkillsRegistry(ctx context.Context, query string, limit int) ([]automation.RegistrySkillItem, error) {
	return i18n.Result(automation.SearchSkillsRegistry(ctx, query, limit))
}

func (d *Desk) FetchRegistrySkill(ctx context.Context, source, skillID string) (automation.RegistrySkillDetail, error) {
	return i18n.Result(automation.FetchRegistrySkill(ctx, source, skillID))
}
