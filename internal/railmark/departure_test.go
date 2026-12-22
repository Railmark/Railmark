package railmark

import (
	"encoding/json"
	"path/filepath"
	"testing"
)

func TestReopenFrozenHandoff(t *testing.T) {
	for _, mode := range []string{"active", "disabled", "missing"} {
		t.Run(mode, func(t *testing.T) {
			ctx := t.Context()
			path := filepath.Join(t.TempDir(), "frozen.db")
			s, err := Open(path)
			if err != nil {
				t.Fatal(err)
			}
			defer s.Close()
			const roster = `{"actors":[{"id":1,"kind":"human","enabled":true},{"id":2,"kind":"human","enabled":true},{"id":3,"kind":"human","enabled":true}],"squads":[]}`
			if _, err = s.ReadPlanning(ctx, roster); err != nil {
				t.Fatal(err)
			}
			v := Version{Name: "V", State: "open"}
			v.ID, err = s.SaveVersion(ctx, v)
			if err != nil {
				t.Fatal(err)
			}
			id, err := s.SaveRequirement(ctx, SaveRequirementInput{VersionID: v.ID, Title: "退款", State: "done", EngineerID: 1, ProductActorID: 2, AssigneeActorID: 1})
			if err != nil {
				t.Fatal(err)
			}
			if _, err = s.db.Exec(`insert into planning_events(requirement_id,body) values(?,json_object('status','confirmed','action','confirm','actorId',2,'requirementId',?,'engineerId',1,'productActorId',2,'revision',1,'questions',json('[{"id":"q","answer":"三次","answerActorId":2}]')))`, id, id); err != nil {
				t.Fatal(err)
			}
			v.Revision = 1
			v.State = "released"
			if _, err = s.SaveVersion(ctx, v); err != nil {
				t.Fatal(err)
			}
			v.Revision++
			var revision int64
			if err = s.db.QueryRow("select value from preferences where key='planning_revision'").Scan(&revision); err != nil {
				t.Fatal(err)
			}
			successor := 3
			if mode == "missing" {
				successor = 0
			}
			profiles := map[string]any{"1": map[string]any{"enabled": false, "handoffSuccessorId": successor}}
			if mode == "disabled" {
				profiles["3"] = map[string]any{"enabled": false}
			}
			raw, _ := json.Marshal(map[string]any{"key": "depart", "expected": revision, "profiles": profiles})
			if err = s.CommitPlanning(ctx, string(raw)); err != nil {
				t.Fatal(err)
			}
			var count int
			if err = s.db.QueryRow("select count(*) from planning_events").Scan(&count); err != nil || count != 1 {
				t.Fatal(count, err)
			}
			if err = s.Close(); err != nil {
				t.Fatal(err)
			}
			re, err := Open(path)
			if err != nil {
				t.Fatal(err)
			}
			defer re.Close()
			for _, state := range []string{"open", "released", "open"} {
				v.State = state
				if _, err = re.SaveVersion(ctx, v); err != nil {
					t.Fatal(err)
				}
				v.Revision++
			}
			if err = re.db.QueryRow("select count(*) from planning_events").Scan(&count); err != nil || count != 2 {
				t.Fatal(count, err)
			}
			var status, answer string
			var engineer, signer int
			if err = re.db.QueryRow(`select body->>'status',body->>'engineerId',body->>'$.questions[0].answer',body->>'$.questions[0].answerActorId' from planning_events order by id desc limit 1`).Scan(&status, &engineer, &answer, &signer); err != nil {
				t.Fatal(err)
			}
			if signer != 2 || answer != "三次" {
				t.Fatal(signer, answer)
			}
			if mode == "active" {
				if engineer != 3 || status != "confirmed" {
					t.Fatal(status, engineer)
				}
			} else if engineer != 0 || status != "transfer" {
				t.Fatal(status, engineer)
			}
			data, err := re.Workspace(ctx)
			if err != nil || data.Requirements[0].EngineerID != int64(engineer) || data.Requirements[0].AssigneeActorID != 1 {
				t.Fatal(data, err)
			}
		})
	}
}

func TestHandoffTransferCannotRewriteDecision(t *testing.T) {
	ctx := t.Context()
	s, err := Open(filepath.Join(t.TempDir(), "transfer.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if _, err = s.ReadPlanning(ctx, `{"actors":[{"id":1,"kind":"human","enabled":false},{"id":2,"kind":"human","enabled":true},{"id":3,"kind":"human","enabled":true}],"squads":[]}`); err != nil {
		t.Fatal(err)
	}
	id, err := s.SaveRequirement(ctx, SaveRequirementInput{Title: "退款", State: "todo"})
	if err != nil {
		t.Fatal(err)
	}
	var snapshot, version, state string
	if err = s.db.QueryRow(liveSource, id).Scan(&snapshot, &version, &state); err != nil {
		t.Fatal(err)
	}
	original := map[string]any{"requirementId": id, "action": "confirm", "status": "confirmed", "actorId": 2, "revision": 1, "productActorId": 2, "engineerId": 1, "snapshot": snapshot, "questions": []any{map[string]any{"id": "q", "revision": 1, "answer": "三次", "answerActorId": 2}}}
	signed, err := json.Marshal(original)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.db.Exec("insert into planning_events(requirement_id,body) values(?,?)", id, string(signed)); err != nil {
		t.Fatal(err)
	}
	var expected int
	if err = s.db.QueryRow("select value from preferences where key='planning_revision'").Scan(&expected); err != nil {
		t.Fatal(err)
	}
	submit := func(action, status string, target int, answer string) error {
		event := map[string]any{"requirementId": id, "action": action, "status": status, "actorId": target, "revision": 1, "productActorId": 2, "engineerId": target, "snapshot": snapshot, "questions": []any{map[string]any{"id": "q", "revision": 1, "answer": answer, "answerActorId": 2}}}
		packet, err := json.Marshal(map[string]any{"key": "retry", "expected": expected, "profiles": map[string]any{}, "events": []any{event}})
		if err != nil {
			t.Fatal(err)
		}
		return s.CommitPlanning(ctx, string(packet))
	}
	if err = submit("continue", "continued", 1, "三次"); err == nil {
		t.Fatal("disabled engineer continued")
	}
	if err = submit("transfer", "confirmed", 3, "四次"); err == nil {
		t.Fatal("changed signed answer")
	}
	if err = submit("transfer", "confirmed", 3, "三次"); err != nil {
		t.Fatal(err)
	}
}
