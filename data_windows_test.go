package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/egoist/mygo"
)

func TestWindowsUserStorage(t *testing.T) {
	for _, user := range []string{"用户 甲", "用户 乙"} {
		profile := filepath.Join(t.TempDir(), user)
		t.Setenv("LOCALAPPDATA", profile)
		dir, err := desktopData()
		if err != nil || dir != filepath.Join(profile, "Railmark", "Data") {
			t.Fatal(dir, err)
		}
		if _, err := os.Stat(dir); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("LOCALAPPDATA", "")
	if _, err := desktopData(); err == nil {
		t.Fatal("unexpected relative fallback")
	}
}

func TestMissingWindowsWebView(t *testing.T) {
	t.Setenv("WEBVIEW2_BROWSER_EXECUTABLE_FOLDER", t.TempDir())
	if issue := webViewIssue("windows", mygo.WebViewAvailable()); !strings.Contains(issue, "WebView2") {
		t.Fatalf("missing runtime not diagnosed: %s", issue)
	}
}
