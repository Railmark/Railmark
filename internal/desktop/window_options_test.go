package desktop

import (
	"testing"

	"github.com/egoist/mygo"
)

func TestWindowProfiles(t *testing.T) {
	win := windowOptions("windows")
	if win.Hidden || win.Transparent || win.TrafficLightPosition != nil || win.TitleBarStyle == mygo.TitleBarHiddenInset || win.StateKey != "workspace" || win.MinHeight != 590 || win.MinWidth != 840 || win.BackgroundColor == "" {
		t.Fatal("incorrect Windows frame")
	}
	mac := windowOptions("darwin")
	if mac.TitleBarStyle != mygo.TitleBarHiddenInset || mac.TrafficLightPosition == nil {
		t.Fatal("missing macOS inset")
	}
	if webViewIssue("windows", true) != "" || webViewIssue("windows", false) == "" {
		t.Fatal("WebView2 preflight")
	}
}
