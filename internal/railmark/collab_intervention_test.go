package railmark

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
)

func TestCollabAdoption(t *testing.T) {
	ctx := t.Context()
	store, err := Open(filepath.Join(t.TempDir(), "adopt.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	if _, err := store.db.Exec("INSERT INTO requirements(id,title,state,updated_at,revision) VALUES(1,'协作','todo','2026-12-26',3)"); err != nil {
		t.Fatal(err)
	}
	const initial = `{"id":"s","name":"顾问","creatorActorId":1,"requirementId":1,"status":"running","stageIndex":0,
		"workflowSnapshot":{"cloud":false,"version":"v"},"stages":[{"id":"sre","slot":"sre","actorId":2,"inputs":[]}],
		"docs":[],"comments":[],"messages":[]}`
	const entry = `{"type":"human","id":"adopt","text":"重试两次","stageIndex":0,"actorId":1,
		"intervention":{"kind":"adopt","roomId":"reply","authorId":1,"seq":1,"revision":1,"requirementRevision":3}}`
	next := strings.Replace(initial, `"messages":[]`, `"messages":[`+entry+`]`, 1)
	command := func(action string, revision int64, token, snapshot string) error {
		if snapshot == "" {
			snapshot = "null"
		}
		payload, err := json.Marshal(collabAction{Action: action, ID: "s", Revision: revision, Token: token, Owner: "本机", Snapshot: json.RawMessage(snapshot)})
		if err != nil {
			t.Fatal(err)
		}
		_, err = store.CollabLedger(ctx, string(payload))
		return err
	}
	const token = "0123456789abcdef0123456789abcdef"
	if err := command("save", 0, "", initial); err != nil {
		t.Fatal(err)
	}
	if err := command("save", 1, "", next); err == nil {
		t.Fatal("accepted without lease")
	}
	if err := command("acquire", 1, token, ""); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []string{
		strings.Replace(next, `"requirementRevision":3`, `"requirementRevision":4`, 1),
		strings.Replace(next, `"actorId":2`, `"actorId":1`, 1),
		strings.Replace(next, `"kind":"adopt"`, `"kind":"assign"`, 1),
	} {
		if err := command("save", 1, token, invalid); err == nil {
			t.Fatal("accepted forged intervention")
		}
	}
	if err := command("save", 1, token, next); err != nil {
		t.Fatal(err)
	}
	var total int
	if err := store.db.QueryRow("SELECT count(*) FROM collab_milestones WHERE type='intervention.adopt'").Scan(&total); err != nil || total != 1 {
		t.Fatal(total, err)
	}
}
