package railmark

import (
	"encoding/json"
	"path/filepath"
	"testing"
)

func TestAuditOwnerWhenVersionReopens(t *testing.T) {
	ctx := t.Context()
	s, err := Open(filepath.Join(t.TempDir(), "v.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	const roster = `{"actors":[{"id":1,"kind":"human","enabled":true},{"id":2,"kind":"human","enabled":true},{"id":3,"kind":"human","enabled":true}],"squads":[]}`
	if _, err := s.ReadPlanning(ctx, roster); err != nil {
		t.Fatal(err)
	}
	vid, err := s.SaveVersion(ctx, Version{Name: "结算V1", State: "open"})
	if err != nil {
		t.Fatal(err)
	}
	rid, err := s.SaveRequirement(ctx, SaveRequirementInput{Title: "退款重试", VersionID: vid, State: "done", AssigneeActorID: 1, EngineerID: 1, ProductActorID: 2})
	if err != nil {
		t.Fatal(err)
	}
	profiles := map[string]any{}
	commit := func(key string, extra map[string]any) {
		var rev int64
		if err := s.db.QueryRow("select value from preferences where key='planning_revision'").Scan(&rev); err != nil {
			t.Fatal(err)
		}
		extra["expected"] = rev
		extra["key"] = key
		extra["profiles"] = profiles
		b, err := json.Marshal(extra)
		if err != nil {
			t.Fatal(err)
		}
		if err = s.CommitPlanning(ctx, string(b)); err != nil {
			t.Fatal(key, err)
		}
	}
	save := func(key, state string, owner int64) {
		data, err := s.Workspace(ctx)
		if err != nil {
			t.Fatal(err)
		}
		v := data.Versions[0]
		v.OwnerID = owner
		v.State = state
		commit(key, map[string]any{"versions": []Version{v}})
	}
	save("set-owner", "open", 1)
	var snap, version, state string
	if err = s.db.QueryRow(liveSource, rid).Scan(&snap, &version, &state); err != nil {
		t.Fatal(err)
	}
	q := map[string]any{"id": "q", "revision": 1, "question": "上限", "required": true, "answer": ""}
	event := map[string]any{"engineerId": 1, "productActorId": 2, "action": "submit", "status": "product", "snapshot": snap, "requirementId": rid, "local": true, "revision": 1, "questions": []any{q}}
	commit("submit", map[string]any{"events": []any{event}})
	event["actorId"] = 2
	event["action"] = "confirm"
	event["status"] = "confirmed"
	q["answerActorId"] = 2
	q["answer"] = "三次"
	commit("confirm", map[string]any{"events": []any{event}})
	save("release", "released", 1)
	profiles["1"] = map[string]any{"enabled": false, "handoffSuccessorId": 3}
	commit("depart", map[string]any{})
	save("order-reopen", "open", 1)
	data, err := s.Workspace(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var enabled int
	if err = s.db.QueryRow("select body->>'enabled' from local_actors where id=1").Scan(&enabled); err != nil {
		t.Fatal(err)
	}
	t.Logf("status=%s owner=%d owner-1-enabled=%d engineer=%d", data.Versions[0].State, data.Versions[0].OwnerID, enabled, data.Requirements[0].EngineerID)
	if data.Requirements[0].EngineerID != 3 || enabled != 0 {
		t.Fatal("setup or transfer failed")
	}
	if data.Versions[0].OwnerID == 1 {
		t.Error("reopened with inactive version owner")
	}
}
