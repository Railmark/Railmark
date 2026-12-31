package main

import (
	"context"
	"encoding/json"
	"runtime"
	"time"

	"github.com/egoist/mygo"
)

var NotificationClick = mygo.NewEvent[string]("notifications:click")
var NotificationStatus = mygo.NewEvent[string]("notifications:status")

const testNotificationID = "railmark-notifications-test"

func (c *notificationCenter) attach(win *mygo.Window) {
	c.supported = func() bool {
		return (runtime.GOOS == "darwin" || runtime.GOOS == "windows") &&
			!win.IsDestroyed() && mygo.NotificationsSupported()
	}
	c.focused = func() bool {
		return win.IsDestroyed() || (!mygo.App.IsHidden() && !win.IsMinimized() && win.IsVisible() && win.IsFocused())
	}
	c.schedule = func(delay time.Duration, run func()) *time.Timer {
		return time.AfterFunc(delay, func() { mygo.RunOnMain(run) })
	}
	c.create = func(opts mygo.NotificationOptions) notificationHandle {
		return mygo.NewNotification(opts)
	}
	c.status = func(s string) {
		// The page can switch accounts while the IPC event is queued.
		payload, _ := json.Marshal(map[string]string{"scope": c.scope, "status": s})
		_ = NotificationStatus.Emit(win, string(payload))
	}
	c.open = func(payload string) {
		showMainWindow(win)
		win.Focus()
		_ = NotificationClick.Emit(win, payload)
	}
	win.OnFocus(c.focus)
	win.OnClosed(c.reset)
	win.Page().OnDidNavigate(func(string) {
		c.ready = false
		c.reset()
	})
}

func (t *Tracker) NotificationStatus() string {
	result := "unsupported"
	if !mygo.App.IsReady() {
		return result
	}
	mygo.RunOnMain(func() {
		if t.desk.notifications.available() {
			result = "supported"
		}
	})
	return result
}

func (c *notificationCenter) test(ctx context.Context) string {
	if !c.available() {
		return "unsupported"
	}
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	handle := c.create(mygo.NotificationOptions{
		ID: testNotificationID, Title: "Railmark", Body: desktopText("桌面通知测试", "Desktop notification test"),
	})
	return notificationResult(handle.ShowContext(ctx))
}

func (t *Tracker) NotificationTest(ctx context.Context) string {
	if !mygo.App.IsReady() {
		return "unsupported"
	}
	status := "failed"
	mygo.RunOnMain(func() { status = t.desk.notifications.test(ctx) })
	return status
}

func (t *Tracker) SyncNotifications(scope string, entriesJSON string) string {
	if !mygo.App.IsReady() {
		return "unsupported"
	}
	var items []notificationItem
	if json.Unmarshal([]byte(entriesJSON), &items) != nil {
		mygo.RunOnMain(t.desk.notifications.reset)
		return "failed"
	}
	result := "unsupported"
	mygo.RunOnMain(func() { result = t.desk.notifications.sync(scope, items) })
	return result
}

// NotificationReady drains a launch click after the page has subscribed.
func (t *Tracker) NotificationReady() string {
	if !mygo.App.IsReady() {
		return ""
	}
	var pending string
	mygo.RunOnMain(func() {
		c := &t.desk.notifications
		c.ready = true
		pending, c.waiting = c.waiting, ""
	})
	return pending
}
