package desktop

import (
	"testing"

	"github.com/egoist/mygo"
)

func TestWindowProfiles(t *testing.T) {
	win := windowOptions("windows")
	if win.Hidden || win.Transparent || win.TrafficLightPosition != nil || win.TitleBarStyle == mygo.TitleBarHiddenInset || win.StateKey != "workspace" || win.MinHeight != 680 || win.MinWidth != 1040 || win.Width != 1240 || win.Height != 820 || win.BackgroundColor == "" {
		t.Fatal("incorrect Windows frame")
	}
	mac := windowOptions("darwin")
	if mac.TitleBarStyle != mygo.TitleBarHiddenInset || mac.TrafficLightPosition == nil || mac.MinHeight != 680 || mac.MinWidth != 1040 || mac.Width != 1240 || mac.Height != 820 {
		t.Fatal("missing macOS inset or dimensions")
	}
	if webViewIssue("windows", true) != "" || webViewIssue("windows", false) == "" {
		t.Fatal("WebView2 preflight")
	}
}
