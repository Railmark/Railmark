package main

import (
	"fmt"
	"log"
	"os"
	"path/filepath"

	"github.com/egoist/mygo"
	_ "github.com/egoist/mygo/locales/zh-Hans"
	_ "github.com/egoist/mygo/locales/zh-Hant"

	"railmark/internal/automation"
	"railmark/internal/instance"
)

var desktopLanguages = []string{"en", "zh-Hans", "zh-Hant"}

// Snapshot the language after MyGo starts its event loop, just like the WebView.
var desktopLanguage string

func desktopText(zh, en string) string {
	if desktopLanguage == "zh-Hans" || desktopLanguage == "zh-Hant" {
		return zh
	}
	return en
}

func main() {
	if len(os.Args) == 3 && os.Args[1] == "--railmark-automation-files" {
		if err := automation.ServeFiles(os.Args[2], os.Stdin, os.Stdout); err != nil {
			os.Exit(1)
		}
		return
	}
	mygo.App.SetLanguages(desktopLanguages...)
	service := &Desk{}
	generate := filepath.Base(os.Getenv("MYGO_GENERATE"))
	if generate == "." || (generate != "mygo-automation.ts" && generate != "mygo-tracker.ts" && generate != "mygo-git.ts") {
		mygo.Bind(service)
	}
	if generate == "." || generate == "mygo-automation.ts" {
		mygo.Bind(&Automation{desk: service})
	}
	if generate == "." || generate == "mygo-tracker.ts" {
		mygo.Bind(&Tracker{desk: service})
	}
	if generate == "." || generate == "mygo-git.ts" {
		mygo.Bind(&GitOps{desk: service})
	}
	var lock *instance.Lock
	var lockErr error
	if windowsDesktop && os.Getenv("MYGO_GENERATE") == "" {
		service.spaces.dir, lockErr = desktopData()
		if lockErr == nil {
			lock, lockErr = instance.Acquire(service.spaces.dir)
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
		desktopLanguage = mygo.App.Locale()
		if windowsDesktop {
			if lockErr != nil || lock == nil {
				startupFailure(fmt.Sprintf(desktopText("无法独占本地资料，请检查目录权限或正在运行的实例。%v", "Cannot lock local data. Check folder permissions and running instances. %v"), lockErr))
				return
			}
			if issue := webViewIssue("windows", mygo.WebViewAvailable()); issue != "" {
				startupFailure(issue)
				return
			}
		}
		if !windowsDesktop {
			data, err := desktopData()
			if err != nil {
				startupFailure(fmt.Sprintf(desktopText("无法打开 Railmark 数据：%v。请保留原数据库，检查磁盘空间与目录权限。", "Cannot open Railmark data: %v. Keep the database and check disk space and folder permissions."), err))
				return
			}
			service.spaces.dir = data
		}
		mygo.App.OnQuit(func() { service.spaces.close() })
		win := createDesktopWindow()
		if win == nil {
			return
		}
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
