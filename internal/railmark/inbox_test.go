package railmark

import (
	"encoding/json"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

const localInboxRoster = `{"actors":[{"id":4,"enabled":true,"kind":"human"},
    {"id":7,"enabled":true,"kind":"human","userId":"local-owner"}]}`

func TestLocalInboxUpgradeAndReceipts(t *testing.T) {
	ctx := t.Context()
	file := filepath.Join(t.TempDir(), "legacy.sqlite3")
	store, err := Open(file)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { store.Close() }()
	id, err := store.SaveRequirement(ctx, SaveRequirementInput{Title: "退款", State: "todo"})
	if err != nil || id != 1 {
		t.Fatal(id, err)
	}
	// Simulate an existing space before the inbox schema was introduced.
	if _, err = store.db.Exec(`DROP TABLE local_inbox;
        INSERT INTO planning_events(requirement_id,body) VALUES(1,'{"revision":1,"productActorId":7,"status":"product"}');
        INSERT INTO collab_sessions(id,requirement_id,revision,snapshot)
        VALUES('s',1,1,'{"messages":[{"id":"m"},{"id":"approval"}]}')`); err != nil {
		t.Fatal(err)
	}
	reopen := func() {
		t.Helper()
		if err := store.Close(); err != nil {
			t.Fatal(err)
		}
		next, err := Open(file)
		if err != nil {
			t.Fatal(err)
		}
		store = next
	}
	reopen()
	before, err := store.ReadPlanning(ctx, localInboxRoster)
	if err != nil {
		t.Fatal(err)
	}
	const handoff = `{"kind":"handoff","id":"handoff:1:1:product:1","requirementId":1,"createdAt":"2026-01-02T00:00:00Z","revision":1,"status":"product","body":"privacy"}`
	const gate = `{"kind":"gate","id":"gate:s:m:m","requirementId":1,"createdAt":"2026-01-02T00:01:00Z","sessionId":"s","messageId":"m"}`
	const result = `{"kind":"result","id":"result:s:approval","requirementId":1,"createdAt":"2026-01-02T00:02:00Z","sessionId":"s","messageId":"approval","status":"approved"}`
	const input = `{"events":[` + handoff + `,` + gate + `,` + result + `]}`
	var view struct {
		Events  []localReviewEvent
		ReadIDs []string
	}
	sync := func(body string) {
		t.Helper()
		raw, err := store.LocalInbox(ctx, localInboxRoster, 7, body)
		if err != nil || strings.Contains(raw, "privacy") || json.Unmarshal([]byte(raw), &view) != nil {
			t.Fatal(raw, err)
		}
	}
	sync(input)
	if len(view.Events) != 3 || len(view.ReadIDs) != 0 {
		t.Fatal(view)
	}
	sync(`{"seen":["handoff:1:1:product:1","activity:s:m","group:s:invite","comment:skip","gate:not-stored"]}`)
	slices.Sort(view.ReadIDs)
	if !slices.Equal(view.ReadIDs, []string{"activity:s:m", "group:s:invite", "handoff:1:1:product:1"}) {
		t.Fatal(view)
	}
	complete := strings.Replace(gate, `"messageId":"m"`, `"messageId":"m","outcome":"approved","readAt":"2026-01-02T00:02:00Z"`, 1)
	sync(`{"events":[` + complete + `]}`)
	sync(input) // Old clients can replay an earlier projection.
	reopen()
	sync(`{}`)
	if len(view.Events) != 3 || len(view.ReadIDs) != 4 {
		t.Fatal(view)
	}
	for _, e := range view.Events {
		if e.Kind == "gate" && (e.Outcome != "approved" || e.ReadAt == "") || e.Kind == "handoff" && e.ReadAt == "" || e.Kind == "result" && e.ReadAt != "" {
			t.Fatalf("unexpected outcome or read receipt %+v", e)
		}
	}
	after, err := store.ReadPlanning(ctx, localInboxRoster)
	if err != nil || after != before {
		t.Fatalf("inbox changed workspace state %v", err)
	}
}

func TestLocalInboxIdentityAndSource(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "local.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	sync := func(id int64, roster string) (string, error) {
		return store.LocalInbox(t.Context(), roster, id, `{"events":[{"kind":"gate","id":"gate:s:bad:bad","sessionId":"s","messageId":"bad","requirementId":1,"createdAt":"2026-01-01T00:00:00Z"}]}`)
	}
	if _, err := sync(4, localInboxRoster); err == nil {
		t.Fatal("placeholder actor received inbox")
	}
	if raw, err := sync(7, localInboxRoster); err != nil || raw != `{"events":[],"readIds":[]}` {
		t.Fatal(raw, err)
	}
	if _, err := store.db.Exec(`INSERT INTO planning_ops(id,body) VALUES('profiles','{"7":{"enabled":false}}')`); err != nil {
		t.Fatal(err)
	}
	for _, actor := range []int64{4, 7} {
		if _, err := sync(actor, localInboxRoster); err == nil {
			t.Fatal("disabled owner or substitute was accepted", actor)
		}
	}
	legacy := strings.Replace(localInboxRoster, `,"userId":"local-owner"`, "", 1)
	if _, err := sync(4, legacy); err != nil {
		t.Fatal(err)
	}
}
