package railmark

import (
	"encoding/json"
	"path/filepath"
	"testing"
)

func TestDiscussion(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "local.db")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	id, err := s.SaveRequirement(ctx, SaveRequirementInput{Title: "退款重试", State: "todo"})
	if err != nil {
		t.Fatal(err)
	}
	before, _ := s.Workspace(ctx)
	message := `{"id":"51bbad15-c3c5-4419-a7e0-1be297aab328","body":"同意","authorName":"代签","mentions":[]}`
	for range 2 {
		if _, err = s.Discussion(ctx, id, message); err != nil {
			t.Fatal(err)
		}
	}
	s.Close()
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	rows, err := s.Discussion(ctx, id, "")
	var comments []map[string]any
	if err != nil || json.Unmarshal([]byte(rows), &comments) != nil || len(comments) != 1 || comments[0]["authorName"] != "本地记录" {
		t.Fatal(err, rows)
	}
	reply := `{"id":"51bbad15-c3c5-4419-a7e0-1be297aab329","body":"回复","replyTo":"51bbad15-c3c5-4419-a7e0-1be297aab328"}`
	rows, err = s.Discussion(ctx, id, reply)
	if err != nil || json.Unmarshal([]byte(rows), &comments) != nil || len(comments) != 2 || comments[1]["rootId"] != comments[0]["id"] {
		t.Fatal(rows, err)
	}
	after, _ := s.Workspace(ctx)
	other, err := s.SaveRequirement(ctx, SaveRequirementInput{Title: "隔离", State: "todo"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.Discussion(ctx, other, reply); err == nil {
		t.Fatal("cross requirement reply")
	}
	if before.Requirements[0].Revision != after.Requirements[0].Revision {
		t.Fatal("comment changed revision")
	}
	if _, err = s.Discussion(ctx, id, `{"id":"51bbad15-c3c5-4419-a7e0-1be297aab328","body":"重复"}`); err == nil {
		t.Fatal("key reused")
	}
}

func TestDiscussionSourceAfterUpgrade(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "legacy.db")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	const roster = `{"actors":[{"id":1,"enabled":true,"kind":"human"},{"id":2,"enabled":true,"kind":"human"}],"squads":[]}`
	if _, err = s.ReadPlanning(ctx, roster); err != nil {
		t.Fatal(err)
	}
	vid, err := s.SaveVersion(ctx, Version{Name: "V1", State: "open"})
	if err != nil {
		t.Fatal(err)
	}
	id, err := s.SaveRequirement(ctx, SaveRequirementInput{Title: "重试", State: "todo", VersionID: vid, Acceptance: "三次"})
	if err != nil {
		t.Fatal(err)
	}
	child, err := s.SaveRequirement(ctx, SaveRequirementInput{ParentID: id, Title: "子任务", State: "todo", VersionID: vid})
	if err != nil {
		t.Fatal(err)
	}
	// Emulate the last pre-discussion schema in this disposable database.
	if _, err = s.db.Exec("drop table requirement_comments"); err != nil {
		t.Fatal(err)
	}
	s.Close()
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	const message = `{"id":"51bbad15-c3c5-4419-a7e0-1be297aab328","body":"同意","mentions":[1]}`
	if _, err = s.Discussion(ctx, child, message); err != nil {
		t.Fatal(err)
	}
	if rows, err := s.Discussion(ctx, id, ""); err != nil || rows != "[]" {
		t.Fatal(rows, err)
	}
	var snap, ver, state string
	if err = s.db.QueryRow(liveSource, id).Scan(&snap, &ver, &state); err != nil {
		t.Fatal(err)
	}
	ref := map[string]any{"commentId": "51bbad15-c3c5-4419-a7e0-1be297aab328", "requirementId": id}
	q := map[string]any{"id": "domestic", "revision": 1, "required": true, "question": "几次", "impact": "国内", "clause": "三次", "sources": []any{ref}}
	event := map[string]any{"requirementId": id, "engineerId": 1, "productActorId": 2, "revision": 1, "local": true, "questions": []any{q}, "snapshot": snap}
	commit := func(action, status string) error {
		var revision int64
		if err = s.db.QueryRow("select value from preferences where key='planning_revision'").Scan(&revision); err != nil {
			t.Fatal(err)
		}
		event["action"] = action
		event["status"] = status
		raw, _ := json.Marshal(map[string]any{"key": action, "profiles": map[string]any{}, "expected": revision, "events": []any{event}})
		return s.CommitPlanning(ctx, string(raw))
	}
	if commit("submit", "product") == nil {
		t.Fatal("accepted wrong source")
	}
	ref["requirementId"] = child
	if err = commit("submit", "product"); err != nil {
		t.Fatal(err)
	}
	q["answer"] = "三次"
	q["answerState"] = "confirmed"
	q["answerActorId"] = 2
	event["actorId"] = 1
	if commit("confirm", "confirmed") == nil {
		t.Fatal("wrong signer accepted")
	}
	event["actorId"] = 2
	q["impact"] = "跨境"
	if commit("confirm", "confirmed") == nil {
		t.Fatal("changed impact accepted")
	}
	q["impact"] = "国内"
	if err = commit("confirm", "confirmed"); err != nil {
		t.Fatal(err)
	}
	event["actorId"] = 1
	if err = commit("continue", "continued"); err != nil {
		t.Fatal(err)
	}
	var got int64
	if err = s.db.QueryRow("select json_extract(body,'$.questions[0].sources[0].requirementId') from planning_events order by id desc limit 1").Scan(&got); err != nil || got != child {
		t.Fatal(got, err)
	}
	read := func() string {
		tx, err := s.db.BeginTx(ctx, nil)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback()
		items, err := readItems(ctx, tx, id, id, snap)
		if err != nil || len(items) != 1 {
			t.Fatal(items, err)
		}
		return items[0].Answer
	}
	if read() != "三次" {
		t.Fatal("continued decision missing")
	}
	if _, err = s.db.Exec("update requirements set state='canceled' where id=?", child); err != nil {
		t.Fatal(err)
	}
	if read() != "" {
		t.Fatal("canceled citation retained")
	}
	if _, err = s.db.Exec("update versions set state='released'"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Discussion(ctx, id, message); err == nil {
		t.Fatal("write to frozen version")
	}
}
