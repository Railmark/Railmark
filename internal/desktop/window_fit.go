package desktop

import (
	"runtime"
	"time"

	"github.com/egoist/mygo"
)

// Screen.WorkArea already excludes the taskbar. MyGo sizes the entire native
// frame in DIPs, including the title bar. Leave an 8 DIP margin on each side
// on first launch. Never convert these dimensions by ScaleFactor again.
func fitOptions(opts mygo.WindowOptions, area mygo.Rectangle) mygo.WindowOptions {
	if area.Width <= 0 || area.Height <= 0 {
		return opts
	}
	opts.Width = min(opts.Width, max(1, area.Width-16))
	opts.Height = min(opts.Height, max(1, area.Height-16))
	opts.MinWidth = min(opts.MinWidth, opts.Width)
	opts.MinHeight = min(opts.MinHeight, opts.Height)
	return opts
}

func fitBounds(r, area mygo.Rectangle, opts mygo.WindowOptions) mygo.Rectangle {
	if area.Width <= 0 || area.Height <= 0 {
		return r
	}
	r.Width = min(area.Width, max(opts.MinWidth, r.Width))
	r.Height = min(area.Height, max(opts.MinHeight, r.Height))
	r.X = max(area.X, min(r.X, area.X+area.Width-r.Width))
	r.Y = max(area.Y, min(r.Y, area.Y+area.Height-r.Height))
	return r
}

// StateKey restores pixel placement after WindowOptions are applied. Correct
// that result on the native thread. Wait for move/resize bursts to settle
// when changing monitors, without intercepting ordinary dragging or Snap.
func watchWorkArea(win *mygo.Window) {
	var last mygo.Display
	var timer *time.Timer
	var force bool
	apply := func() {
		if win.IsDestroyed() || win.IsMinimized() || win.IsFullScreen() {
			return
		}
		r := win.Bounds()
		display := mygo.Screen.DisplayMatching(r)
		b := display.Bounds
		if r.X >= b.X+b.Width || r.Y >= b.Y+b.Height || r.X+r.Width <= b.X || r.Y+r.Height <= b.Y {
			display = mygo.Screen.PrimaryDisplay()
		}
		if !force && last.ID == display.ID && last.WorkArea == display.WorkArea && last.ScaleFactor == display.ScaleFactor {
			return
		}
		last, force = display, false
		opts := fitOptions(windowOptions(runtime.GOOS), display.WorkArea)
		win.SetMinimumSize(opts.MinWidth, opts.MinHeight)
		if next := fitBounds(r, display.WorkArea, opts); !win.IsMaximized() && next != r {
			win.SetBounds(next)
		}
	}
	schedule := func() {
		if timer != nil {
			timer.Stop()
		}
		timer = time.AfterFunc(180*time.Millisecond, func() { mygo.RunOnMain(apply) })
	}
	recheck := func() { force = true; schedule() }
	win.OnMove(schedule)
	win.OnResize(schedule)
	win.OnUnmaximize(recheck)
	win.OnRestore(recheck)
	win.OnLeaveFullScreen(recheck)
	off := mygo.Screen.OnDisplaysChanged(recheck)
	win.OnClosed(func() {
		off()
		if timer != nil {
			timer.Stop()
		}
	})
	force = true
	apply()
}
