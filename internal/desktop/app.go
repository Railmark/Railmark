package desktop

import (
	"fmt"
	"log"
	"os"

	"github.com/egoist/mygo"
	_ "github.com/egoist/mygo/locales/zh-Hans"
	_ "github.com/egoist/mygo/locales/zh-Hant"

	"railmark/internal/instance"
	"railmark/lib/i18n"
)

// Run starts the native application after the bridge services have been bound.
func Run(service *Desk, icons Icons) {
	service.icons = icons
	mygo.App.SetLanguages(desktopLanguages...)
	mygo.App.OnNotificationClick(service.notifications.click)
	var lock *instance.Lock
	var lockErr error
	if windowsDesktop && os.Getenv("MYGO_GENERATE") == "" {
		service.Spaces.dir, lockErr = DataDir()
		if lockErr == nil {
			lock, lockErr = instance.Acquire(service.Spaces.dir)
		}
		if lockErr == nil && lock == nil {
			return
		}
		if lock != nil {
			defer func() {
				if err := lock.Close(); err != nil {
					log.Print(err)
				}
			}()
		}
	}
	mygo.App.WhenReady(func() {
		initDesktopLanguage()
		if windowsDesktop {
			if lockErr != nil || lock == nil {
				startupFailure(fmt.Sprintf(Text("无法独占本地资料，请检查目录权限或正在运行的实例。%s", "Cannot lock local data. Check folder permissions and running instances. %s"), i18n.ErrorText(lockErr)))
				return
			}
			if issue := webViewIssue("windows", mygo.WebViewAvailable()); issue != "" {
				startupFailure(issue)
				return
			}
		}
		if !windowsDesktop {
			data, err := DataDir()
			if err != nil {
				startupFailure(fmt.Sprintf(Text("无法打开 Railmark 数据：%s。请保留原数据库，检查磁盘空间与目录权限。", "Cannot open Railmark data: %s. Keep the database and check disk space and folder permissions."), i18n.ErrorText(err)))
				return
			}
			service.Spaces.dir = data
		}
		mygo.App.OnQuit(func() { service.Spaces.Close() })
		mygo.Theme.OnUpdated(func() { service.syncNativeAppIcon() })
		mygo.App.OnWindowCreated(func(w *mygo.Window) { service.applyWindowIcon(w) })
		win := createDesktopWindow()
		if win == nil {
			return
		}
		service.notifications.attach(win)
		service.applyWindowIcon(win)
		if windowsDesktop {
			watchFirstLoad(win)
			lock.Listen(func() {
				mygo.RunOnMain(func() {
					if !win.IsDestroyed() {
						showMainWindow(win)
						win.Focus()
					}
				})
			})
		}
		setupTray(win, service)
	})
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
