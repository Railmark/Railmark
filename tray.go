package main

import (
	"context"
	_ "embed"
	"log"

	"github.com/egoist/mygo"

	"railmark/internal/railmark"
)

//go:embed resources/tray.png
var trayIcon []byte

// TrayAction 告诉页面选了哪个菜单栏菜单项。
var TrayAction = mygo.NewEvent[string]("tray:action")

const (
	trayOpenCurrentVersion = "open-current-version"
	trayNewRequirement     = "new-requirement"
)

// currentVersionID picks the version the workspace treats as current, the
// same way the page does after loading: the saved last version if it still
// exists, otherwise the first version in the list. 0 means there is none.
func currentVersionID(data railmark.Workspace) int64 {
	for _, version := range data.Versions {
		if version.ID == data.LastVersionID {
			return version.ID
		}
	}
	if len(data.Versions) > 0 {
		return data.Versions[0].ID
	}
	return 0
}

// showMainWindow brings the main window to the front, restoring it when it
// is minimized and unhiding the app when it was hidden with Cmd+H.
func showMainWindow(win *mygo.Window) {
	if win == nil || win.IsDestroyed() {
		return
	}
	if mygo.App.IsHidden() {
		mygo.App.Show()
	}
	if win.IsMinimized() {
		win.Restore()
	}
	win.Show()
}

// setupTray adds the Railmark menu bar icon. A left click opens the main
// window; a right click (or Control-click) opens a menu with 「打开当前版本」
// and 「新建需求」. The menu is not attached up front, because on macOS an
// attached menu would take over the left click.
func setupTray(win *mygo.Window, service *Desk) {
	openVersion := &mygo.MenuItem{Label: desktopText("打开当前版本", "Open current version"), Click: func(*mygo.MenuItem, *mygo.Window) {
		showMainWindow(win)
		_ = TrayAction.Emit(win, trayOpenCurrentVersion)
	}}
	newRequirement := &mygo.MenuItem{Label: desktopText("新建需求", "New issue"), Click: func(*mygo.MenuItem, *mygo.Window) {
		showMainWindow(win)
		_ = TrayAction.Emit(win, trayNewRequirement)
	}}
	items := []*mygo.MenuItem{openVersion, newRequirement}
	var quit *mygo.MenuItem
	if windowsDesktop {
		quit = &mygo.MenuItem{Label: desktopText("退出 Railmark", "Quit Railmark"), Click: func(*mygo.MenuItem, *mygo.Window) { mygo.App.Quit() }}
		items = append(items, quit)
	}
	menu := mygo.NewMenu(items)

	tray, err := mygo.NewTray(mygo.TrayOptions{
		ID:             "railmark",
		Icon:           trayIcon,
		IconIsTemplate: true,
		ToolTip:        "Railmark",
	})
	if err != nil {
		log.Printf("菜单栏图标：%v", err)
		return
	}
	tray.OnClick(func() { showMainWindow(win) })
	tray.OnRightClick(func() {
		openVersion.SetLabel(desktopText("打开当前版本", "Open current version"))
		newRequirement.SetLabel(desktopText("新建需求", "New issue"))
		if quit != nil {
			quit.SetLabel(desktopText("退出 Railmark", "Quit Railmark"))
		}
		hasVersion := service.hasCurrentVersion()
		openVersion.SetEnabled(hasVersion)
		newRequirement.SetEnabled(true)
		tray.SetMenu(menu)
		defer tray.SetMenu(nil)
		tray.PopUpMenu()
	})
	mygo.App.OnWillQuit(func(*mygo.QuitEvent) { tray.Destroy() })
}

// hasCurrentVersion reports whether a version exists to open.
func (d *Desk) hasCurrentVersion() bool {
	if d.current() == nil {
		return false
	}
	data, err := d.current().Workspace(context.Background())
	if err != nil {
		log.Printf("菜单栏读取版本：%v", err)
		return false
	}
	return currentVersionID(data) != 0
}
