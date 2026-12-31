package main

import (
	_ "embed"
	"os"
	"path/filepath"

	"github.com/egoist/mygo"

	"railmark/internal/automation"
	"railmark/internal/desktop"
	"railmark/internal/desktop/git"
	"railmark/internal/desktop/workflow"
)

//go:embed resources/icon.png
var darkAppIconPNG []byte

//go:embed resources/icon-light.png
var lightAppIconPNG []byte

//go:embed resources/tray.png
var trayIcon []byte

func main() {
	if len(os.Args) == 3 && os.Args[1] == "--railmark-automation-files" {
		if err := automation.ServeFiles(os.Args[2], os.Stdin, os.Stdout); err != nil {
			os.Exit(1)
		}
		return
	}

	service := &desktop.Desk{}
	repos := git.New(service)
	generate := filepath.Base(os.Getenv("MYGO_GENERATE"))
	if generate == "." || (generate != "mygo-automation.ts" && generate != "mygo-tracker.ts" && generate != "mygo-git.ts") {
		mygo.Bind(service)
	}
	if generate == "." || generate == "mygo-automation.ts" {
		mygo.Bind(workflow.New(repos))
	}
	if generate == "." || generate == "mygo-tracker.ts" {
		mygo.Bind(desktop.NewTracker(service))
	}
	if generate == "." || generate == "mygo-git.ts" {
		mygo.Bind(repos)
	}
	desktop.Run(service, desktop.Icons{Dark: darkAppIconPNG, Light: lightAppIconPNG, Tray: trayIcon})
}
