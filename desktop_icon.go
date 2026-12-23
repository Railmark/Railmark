package main

import (
	"context"
	_ "embed"
	"log"

	"github.com/egoist/mygo"

	"railmark/lib/i18n"
)

//go:embed resources/icon.png
var darkAppIconPNG []byte

//go:embed resources/icon-light.png
var lightAppIconPNG []byte

func resolveAppIconVariant(mode string, isDark bool) string {
	switch mode {
	case "light":
		return "light"
	case "system":
		if !isDark {
			return "light"
		}
	}
	return "dark"
}

func appIconBytes(variant string) []byte {
	if variant == "light" {
		return lightAppIconPNG
	}
	return darkAppIconPNG
}

func (d *Desk) AppIcon(ctx context.Context) (string, error) {
	return i18n.Result(d.current().AppIcon(ctx))
}

func (d *Desk) SetAppIcon(ctx context.Context, mode string) error {
	d.appearanceMu.Lock()
	if err := d.current().SetAppIcon(ctx, mode); err != nil {
		d.appearanceMu.Unlock()
		return i18n.Display(err)
	}
	d.appIconMode = mode
	d.appearanceMu.Unlock()
	d.syncNativeAppIcon()
	return nil
}

func (d *Desk) applySavedAppIcon(mode string) {
	if mode == "" {
		mode = "dark"
	}
	d.appearanceMu.Lock()
	d.appIconMode = mode
	d.appearanceMu.Unlock()
	d.syncNativeAppIcon()
}

func (d *Desk) currentAppIconBytes() []byte {
	d.appearanceMu.Lock()
	mode := d.appIconMode
	d.appearanceMu.Unlock()
	variant := resolveAppIconVariant(mode, mygo.Theme.IsDark())
	return appIconBytes(variant)
}

func (d *Desk) syncNativeAppIcon() {
	if !mygo.App.IsReady() {
		return
	}
	png := d.currentAppIconBytes()
	if err := mygo.App.Dock.SetIcon(png); err != nil {
		log.Printf("更新程序坞图标：%v", err)
	}
	for _, win := range mygo.Windows() {
		if !win.IsDestroyed() {
			if err := win.SetIcon(png); err != nil {
				log.Printf("更新窗口图标：%v", err)
			}
		}
	}
}

func (d *Desk) applyWindowIcon(win *mygo.Window) {
	if win == nil || win.IsDestroyed() || !mygo.App.IsReady() {
		return
	}
	if err := win.SetIcon(d.currentAppIconBytes()); err != nil {
		log.Printf("设置窗口图标：%v", err)
	}
}
