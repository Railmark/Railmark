package desktop

import (
	"encoding/json"
	"strings"
	"testing"

	"railmark/internal/desktop/desktoptest"
)

func TestInboxRequiresRegisteredSpace(t *testing.T) {
	d := &Desk{}
	d.Spaces.dir = t.TempDir()
	desktoptest.Start(t, d, 2)
	defer d.Spaces.Close()
	snapshot := d.Spaces.profile
	snapshot.Actors = []json.RawMessage{
		json.RawMessage(`{"id":120,"teamId":1,"kind":"human","userId":"local-owner","enabled":true}`),
		json.RawMessage(`{"id":121,"teamId":2,"kind":"human","userId":"local-owner","enabled":true}`),
	}
	snapshot.Next = 122
	raw, err := json.Marshal(snapshot)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.SaveProfile(string(raw)); err != nil {
		t.Fatal(err)
	}
	inbox := &Tracker{desk: d}
	ctx := t.Context()
	one, two := snapshot.Key(1), snapshot.Key(2)
	const mark = `{"seen":["group:s:m"]}`
	if _, err := inbox.LocalInbox(ctx, two, 1, 120, mark); err == nil {
		t.Fatal("another profile key was accepted")
	}
	if _, err := inbox.LocalInbox(ctx, one, 1, 120, mark); err != nil {
		t.Fatal(err)
	}
	if err := d.SelectSpace(2, two); err != nil {
		t.Fatal(err)
	}
	if _, err := inbox.LocalInbox(ctx, one, 1, 120, mark); err == nil {
		t.Fatal("old space remains writable")
	}
	if _, err := inbox.LocalInbox(ctx, two, 2, 120, mark); err == nil {
		t.Fatal("wrong actor was accepted")
	}
	if body, err := inbox.LocalInbox(ctx, two, 2, 121, `{}`); err != nil || strings.Contains(body, "group:s:m") {
		t.Fatal(body, err)
	}
	if err := d.SelectSpace(1, one); err != nil {
		t.Fatal(err)
	}
	if body, err := inbox.LocalInbox(ctx, one, 1, 120, `{}`); err != nil || !strings.Contains(body, "group:s:m") {
		t.Fatal(body, err)
	}
}
