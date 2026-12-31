package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/egoist/mygo"
)

// All state is owned by MyGo's UI thread. A snapshot contains every eligible
// unread item, but only live additions have Notify set. No business text is
// accepted by the OS adapter.
type notificationItem struct {
	ID       string `json:"id"`
	Category string `json:"category"`
	Notify   bool   `json:"notify"`
}

type notificationTarget struct {
	Scope string `json:"scope"`
	ID    string `json:"id,omitempty"`
}

type notificationHandle interface {
	ID() string
	ShowContext(context.Context) error
	Close()
}

type notificationDelivery struct {
	handle notificationHandle
	items  map[string]string
	cancel context.CancelFunc
}

type notificationCenter struct {
	supported func() bool
	focused   func() bool
	schedule  func(time.Duration, func()) *time.Timer
	create    func(mygo.NotificationOptions) notificationHandle
	status    func(string)
	open      func(string)

	scope   string
	seen    map[string]bool
	pending map[string]string
	shown   map[string]*notificationDelivery
	timer   *time.Timer
	ready   bool
	waiting string
}

func (c *notificationCenter) available() bool {
	return c.supported != nil && c.supported()
}

func (c *notificationCenter) stopBatch() {
	if c.timer != nil {
		c.timer.Stop()
		c.timer = nil
	}
	c.pending = nil
}

func (c *notificationCenter) remove(key string) {
	if d := c.shown[key]; d != nil {
		delete(c.shown, key)
		if d.cancel != nil {
			d.cancel()
		}
		d.handle.Close()
	}
}

func (c *notificationCenter) focus() {
	c.stopBatch()
	for key, d := range c.shown {
		// Restoring the window may be part of the click itself. Keep the
		// mapping for notifications already submitted.
		if d.cancel != nil {
			c.remove(key)
		}
	}
}

func (c *notificationCenter) reset() {
	c.stopBatch()
	for key := range c.shown {
		c.remove(key)
	}
	c.scope, c.seen = "", nil
	if c.waiting != "" {
		c.waiting = clickJSON(notificationTarget{})
	}
}

func (c *notificationCenter) sync(scope string, items []notificationItem) string {
	if scope != c.scope || scope == "" {
		c.reset()
	}
	if !c.available() {
		c.reset()
		return "unsupported"
	}
	if scope == "" {
		return "supported"
	}
	if c.scope == "" {
		c.scope = scope
		c.seen = make(map[string]bool)
		c.shown = make(map[string]*notificationDelivery)
	}
	eligible := make(map[string]string, len(items))
	foreground := c.focused()
	for _, item := range items {
		if item.ID == "" || (item.Category != "mentions" && item.Category != "tasks" && item.Category != "results") {
			c.reset()
			return "failed"
		}
		eligible[item.ID] = item.Category
		if item.Notify && !foreground && !c.seen[item.ID] {
			if c.pending == nil {
				c.pending = make(map[string]string)
			}
			c.pending[item.ID] = item.Category
		}
		// A foreground event, historical record or failed attempt must
		// never become a new delivery through a subsequent refresh.
		c.seen[item.ID] = true
	}
	for key, d := range c.shown {
		for id, category := range d.items {
			if eligible[id] != category {
				c.remove(key)
				break
			}
		}
	}
	for id, category := range c.pending {
		if eligible[id] != category {
			delete(c.pending, id)
		}
	}
	if foreground {
		c.focus()
	} else if len(c.pending) == 0 {
		c.stopBatch()
	} else if c.timer == nil {
		var timer *time.Timer
		timer = c.schedule(3*time.Second, func() {
			if c.timer == timer {
				c.flush()
			}
		})
		c.timer = timer
	}
	return "supported"
}

func notificationBody(items map[string]string) string {
	if len(items) == 1 {
		for _, category := range items {
			switch category {
			case "tasks":
				return desktopText("有 1 项待你处理", "1 item needs your attention")
			case "results":
				return desktopText("有 1 条新的审核结果", "1 new review result")
			default:
				return desktopText("有 1 条新的提及或回复", "1 new mention or reply")
			}
		}
	}
	return fmt.Sprintf(desktopText("有 %d 条新提醒", "%d new notifications"), len(items))
}

func notificationResult(err error) string {
	switch {
	case err == nil:
		return "submitted"
	case errors.Is(err, mygo.ErrNotificationsDenied):
		return "denied"
	case errors.Is(err, context.DeadlineExceeded):
		return "timeout"
	default:
		return "failed"
	}
}

func (c *notificationCenter) flush() {
	items := c.pending
	c.stopBatch()
	if len(items) == 0 || c.focused() {
		return
	}
	if !c.available() {
		c.status("unsupported")
		return
	}
	// MyGo generates the opaque notification identifier. The identifier,
	// title and body are all that leave the process.
	handle := c.create(mygo.NotificationOptions{Title: "Railmark", Body: notificationBody(items)})
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	key := handle.ID()
	d := &notificationDelivery{handle: handle, items: items, cancel: cancel}
	c.shown[key] = d
	// ShowContext may dispatch nested UI events while waiting for the OS.
	err := handle.ShowContext(ctx)
	if c.shown[key] != d {
		return
	}
	d.cancel = nil
	if err != nil {
		c.remove(key)
	}
	c.status(notificationResult(err))
}

func clickJSON(target notificationTarget) string {
	payload, _ := json.Marshal(target)
	return string(payload)
}

func (c *notificationCenter) click(key string) {
	if key == testNotificationID {
		return
	}
	var target notificationTarget
	if d := c.shown[key]; d != nil {
		target.Scope = c.scope
		if len(d.items) == 1 {
			for id := range d.items {
				target.ID = id
			}
		}
		c.remove(key)
	}
	// An unknown identifier (including a previous process) can only open
	// the current safe landing page. Never parse a route from the OS.
	if !c.ready {
		c.waiting = clickJSON(target)
		return
	}
	c.open(clickJSON(target))
}
