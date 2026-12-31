package desktop

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/egoist/mygo"
)

type fakeNotification struct {
	id     string
	closed bool
	show   func(context.Context) error
	opts   mygo.NotificationOptions
}

func (n *fakeNotification) ID() string                            { return n.id }
func (n *fakeNotification) Close()                                { n.closed = true }
func (n *fakeNotification) ShowContext(ctx context.Context) error { return n.show(ctx) }

type notificationRig struct {
	notificationCenter
	foreground bool
	output     []*fakeNotification
	next       func(context.Context) error
	statuses   []string
	clicks     []notificationTarget
}

func newNotificationRig(t *testing.T) *notificationRig {
	r := &notificationRig{next: func(context.Context) error { return nil }}
	r.ready = true
	r.focused = func() bool { return r.foreground }
	r.supported = func() bool { return true }
	r.schedule = time.AfterFunc
	r.create = func(o mygo.NotificationOptions) notificationHandle {
		n := &fakeNotification{id: fmt.Sprint(len(r.output)), show: r.next, opts: o}
		r.output = append(r.output, n)
		return n
	}
	r.open = func(payload string) {
		var target notificationTarget
		if err := json.Unmarshal([]byte(payload), &target); err != nil {
			t.Fatal(err)
		}
		r.clicks = append(r.clicks, target)
	}
	r.status = func(status string) { r.statuses = append(r.statuses, status) }
	return r
}

func advanceNotifications(d time.Duration) {
	time.Sleep(d)
	synctest.Wait()
}

func TestNotificationOptInAndPermission(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		r := newNotificationRig(t)
		r.supported = func() bool { return false }
		if r.test(t.Context()) != "unsupported" || r.sync("scope", nil) != "unsupported" || len(r.output) > 0 {
			t.Fatal("unsupported platform attempted delivery")
		}
		r.supported = func() bool { return true }
		for _, tc := range []struct {
			want string
			err  error
		}{
			{"submitted", nil},
			{"denied", fmt.Errorf("wrapped: %w", mygo.ErrNotificationsDenied)},
			{"failed", errors.New("unavailable")},
		} {
			r.next = func(context.Context) error { return tc.err }
			if got := r.test(t.Context()); got != tc.want {
				t.Fatalf("got %q, want %q", got, tc.want)
			}
		}
		r.next = func(ctx context.Context) error {
			<-ctx.Done()
			return ctx.Err()
		}
		if status := r.test(t.Context()); status != "timeout" {
			t.Fatal(status)
		}
		r.click(testNotificationID)
		if len(r.clicks) != 0 || len(r.shown) != 0 || r.output[0].opts.ID != testNotificationID {
			t.Fatal("test created a navigable inbox event")
		}
	})
}

func TestNotificationFixedBatchAndPrivatePayload(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		r := newNotificationRig(t)
		items := []notificationItem{
			{"private-1", "tasks", true}, {"private-2", "results", true}, {"private-3", "mentions", true},
			{"private-4", "tasks", true}, {"private-5", "mentions", true},
		}
		r.sync("private-team", items[:1])
		advanceNotifications(2 * time.Second)
		r.sync("private-team", items)
		r.sync("private-team", items[1:]) // the first event became read on another device
		advanceNotifications(999 * time.Millisecond)
		if len(r.output) != 0 {
			t.Fatal("batch was submitted too early")
		}
		advanceNotifications(time.Millisecond)
		if len(r.output) != 1 || !slices.Equal(r.statuses, []string{"submitted"}) {
			t.Fatal("a later event should not extend the fixed deadline", r.statuses)
		}
		o := r.output[0].opts
		if o.ID != "" || o.Title != "Railmark" || !strings.Contains(o.Body, "4") || strings.Contains(fmt.Sprint(o), "private") {
			t.Fatal("unexpected system payload", o)
		}
		r.click("0")
		if !slices.Equal(r.clicks, []notificationTarget{{Scope: "private-team"}}) {
			t.Fatal("summary opened a specific item", r.clicks)
		}
		r.sync("private-team", items)
		advanceNotifications(4 * time.Second)
		if len(r.output) != 1 {
			t.Fatal("refresh repeated a notification")
		}
	})
}

func TestNotificationBaselineAndForeground(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		r := newNotificationRig(t)
		baseline := []notificationItem{{"old", "mentions", false}}
		r.sync("scope", baseline)
		r.foreground = true
		rows := []notificationItem{{"old", "mentions", true}, {"foreground", "tasks", true}}
		r.sync("scope", rows)
		r.foreground = false
		r.sync("scope", rows)
		advanceNotifications(4 * time.Second)
		r.sync("scope", []notificationItem{{"focus-gained", "tasks", true}})
		r.focus()
		advanceNotifications(4 * time.Second)
		r.sync("scope", []notificationItem{{"front-at-flush", "tasks", true}})
		r.foreground = true
		advanceNotifications(4 * time.Second)
		if len(r.output) > 0 {
			t.Fatal("baseline or foreground event was sent")
		}
	})
}

func TestNotificationClickAndInvalidation(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		r := newNotificationRig(t)
		r.ready = false
		r.click("unknown-id")
		if r.waiting != clickJSON(notificationTarget{}) || len(r.clicks) != 0 {
			t.Fatal("unexpected cold-start target")
		}
		r.ready = true
		rows := []notificationItem{{"one", "tasks", true}, {"two", "mentions", true}}
		r.sync("a", rows)
		r.sync("a", rows[1:])
		advanceNotifications(3 * time.Second)
		r.focus()
		r.click("0")
		r.click("0")
		r.sync("a", []notificationItem{{"three", "tasks", true}})
		advanceNotifications(3 * time.Second)
		r.sync("b", nil)
		r.click("1")
		if len(r.output) != 2 || !r.output[0].closed || !r.output[1].closed ||
			!slices.Equal(r.clicks, []notificationTarget{{Scope: "a", ID: "two"}, {}, {}}) {
			t.Fatal("stale or duplicate click acquired a target", r.clicks)
		}
		r.sync("b", rows)
		r.sync("", nil)
		advanceNotifications(4 * time.Second)
		if len(r.output) != 2 {
			t.Fatal("disabled workspace delivered a pending batch")
		}
	})
}

func TestNotificationDeniedAndScopeChangeDuringSubmission(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		r := newNotificationRig(t)
		r.next = func(context.Context) error { return mygo.ErrNotificationsDenied }
		items := []notificationItem{{"item", "results", true}}
		r.sync("a", items)
		advanceNotifications(3 * time.Second)
		r.sync("a", items)
		advanceNotifications(3 * time.Second)
		if !slices.Equal(r.statuses, []string{"denied"}) || len(r.shown) != 0 {
			t.Fatal("a denied request was retried", r.statuses)
		}
		r.next = func(ctx context.Context) error {
			r.sync("c", nil) // a nested event during ShowContext
			if ctx.Err() == nil {
				t.Error("lost scope did not cancel submission")
			}
			return mygo.ErrNotificationsDenied
		}
		r.sync("b", items)
		advanceNotifications(3 * time.Second)
		if len(r.output) != 2 || !r.output[1].closed || len(r.statuses) != 1 || len(r.shown) != 0 {
			t.Fatal("late OS response escaped into next workspace", r.statuses)
		}
	})
}

func TestNotificationOutsideDesktop(t *testing.T) {
	tracker := Tracker{desk: &Desk{}}
	if tracker.NotificationStatus() != "unsupported" || tracker.NotificationReady() != "" ||
		tracker.NotificationTest(t.Context()) != "unsupported" || tracker.SyncNotifications("scope", "[]") != "unsupported" {
		t.Fatal("native notification methods should be unavailable outside the application")
	}
}

func TestNotificationRemovalAndTimeout(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		r := newNotificationRig(t)
		r.sync("scope", []notificationItem{{"removed", "mentions", true}})
		r.sync("scope", nil)
		advanceNotifications(4 * time.Second)
		r.sync("scope", []notificationItem{{"revoked", "tasks", true}})
		advanceNotifications(3 * time.Second)
		r.sync("scope", nil)
		if len(r.output) != 1 || !r.output[0].closed {
			t.Fatal("removing an event did not cancel or withdraw its notification")
		}
		r.next = func(ctx context.Context) error {
			<-ctx.Done()
			return ctx.Err()
		}
		rows := []notificationItem{{"timeout", "results", true}}
		r.sync("scope", rows)
		advanceNotifications(14 * time.Second)
		r.sync("scope", rows)
		advanceNotifications(4 * time.Second)
		if !slices.Equal(r.statuses, []string{"submitted", "timeout"}) || len(r.shown) > 0 || !r.output[1].closed {
			t.Fatal("timeout must be observable and final", r.statuses)
		}
	})
}
