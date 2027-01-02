package desktop

import (
	"fmt"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/egoist/mygo"
)

const windowsDesktop = runtime.GOOS == "windows"

func repairWebView() string {
	return Text("请安装或修复 Microsoft Edge WebView2 Runtime，然后重启 Railmark。",
		"Install or repair Microsoft Edge WebView2 Runtime and restart Railmark.") +
		"\nhttps://developer.microsoft.com/microsoft-edge/webview2/"
}

func windowOptions(platform string) mygo.WindowOptions {
	opts := mygo.WindowOptions{Title: "Railmark", URL: "/", Width: 1240, Height: 820, MinWidth: 1040, MinHeight: 680, StateKey: "workspace"}
	if platform == "darwin" {
		opts.TitleBarStyle = mygo.TitleBarHiddenInset
		opts.TrafficLightPosition = &mygo.Point{X: 17, Y: 22}
	}
	if platform == "windows" {
		opts.BackgroundColor = "light-dark(#f6f8fa, #0e0f12)"
	}
	return opts
}

func webViewIssue(platform string, available bool) string {
	if platform == "windows" && !available {
		return repairWebView()
	}
	return ""
}

func startupFailure(reason string) {
	log.Print(reason)
	if windowsDesktop {
		if dir, err := mygo.App.Path(mygo.PathLogs); err == nil {
			file := filepath.Join(dir, "last-startup-error.log")
			if err := os.WriteFile(file, []byte(time.Now().Format(time.RFC3339)+"\n"+reason+"\n"), 0600); err != nil {
				log.Print(err)
			} else {
				reason += Text("\n诊断记录：", "\nDiagnostic log: ") + file
			}
		}
	}
	mygo.Dialog.Error(Text("Railmark 启动失败", "Railmark failed to start"), reason)
	mygo.App.Quit()
}

func createDesktopWindow() (win *mygo.Window) {
	opts := windowOptions(runtime.GOOS)
	if runtime.GOOS == "darwin" || windowsDesktop {
		opts = fitOptions(opts, mygo.Screen.PrimaryDisplay().WorkArea)
	}
	if windowsDesktop {
		// MyGo 0.9.1 raises a panic for synchronous native creation failures.
		defer func() {
			if v := recover(); v != nil {
				if !strings.HasPrefix(fmt.Sprint(v), "mygo: cannot create window:") {
					panic(v)
				}
				startupFailure(fmt.Sprint(v) + "\n" + repairWebView())
			}
		}()
	}
	win = mygo.NewWindow(opts)
	if runtime.GOOS == "darwin" || windowsDesktop {
		watchWorkArea(win)
	}
	return win
}

// Environment/controller creation can fail before any navigation event.
func watchFirstLoad(win *mygo.Window) {
	done := false
	finish := func(reason string) {
		if done || win.IsDestroyed() {
			return
		}
		done = true
		if reason != "" {
			startupFailure(reason + "\n" + repairWebView())
		}
	}
	timer := time.AfterFunc(45*time.Second, func() {
		mygo.RunOnMain(func() {
			finish(Text("首页加载超时。请检查应用文件和用户目录的访问权限。", "Startup timed out. Check app files and access to your user folder."))
		})
	})
	win.OnClosed(func() { done = true; timer.Stop() })
	win.Page().OnDidFinishLoad(func() { timer.Stop(); finish("") })
	win.Page().OnDidFailLoad(func(e *mygo.LoadError) {
		timer.Stop()
		finish(fmt.Sprintf(Text("首页加载失败（%d）。", "Failed to load the home page (%d)."), e.Code))
	})
}
