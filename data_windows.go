package main

import (
	"os"
	"path/filepath"

	"railmark/lib/i18n"
)

// Keep WAL files on local storage even when the roaming profile is redirected.
// WebView2 has its own sibling directory managed by MyGo.
func desktopData() (string, error) {
	root, err := os.UserCacheDir()
	if err != nil || !filepath.IsAbs(root) {
		return "", i18n.New("无法定位用户的 LocalAppData")
	}
	dir := filepath.Join(root, "Railmark", "Data")
	return dir, os.MkdirAll(dir, 0700)
}
