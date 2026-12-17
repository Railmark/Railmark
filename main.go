package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"path/filepath"

	"github.com/egoist/mygo"

	"railmark/internal/automation"
)

func main() {
	if len(os.Args) == 3 && os.Args[1] == "--railmark-automation-files" {
		if err := automation.ServeFiles(os.Args[2], os.Stdin, os.Stdout); err != nil {
			os.Exit(1)
		}
		return
	}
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
	var win *mygo.Window
	if windowsDesktop {
		if !mygo.App.RequestSingleInstanceLock() {
			return
		}
		mygo.App.OnSecondInstance(func([]string, string) {
			if win != nil && !win.IsDestroyed() {
				showMainWindow(win)
				win.Focus()
			}
		})
	}
	mygo.App.WhenReady(func() {
		if windowsDesktop {
			if issue := webViewIssue("windows", mygo.WebViewAvailable()); issue != "" {
				startupFailure(issue)
				return
			}
		}
		data, err := desktopData()
		if err == nil {
			service.spaces.dir = data
			err = service.SelectSpace(1)
		}
		if err != nil {
			startupFailure(fmt.Sprintf("无法打开 Railmark 数据：%v。请保留原数据库，检查磁盘空间与目录权限。", err))
			return
		}
		if mode, err := service.current().Appearance(context.Background()); err == nil {
			mygo.Theme.SetSource(mygo.ThemeSource(mode))
		} else {
			log.Printf("读取外观偏好：%v", err)
		}
		mygo.App.OnQuit(func() { service.spaces.close() })
		win = createDesktopWindow()
		if win == nil {
			return
		}
		if windowsDesktop {
			watchFirstLoad(win)
		}
		setupTray(win, service)
	})
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
