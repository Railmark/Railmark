package railmark

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
)

func TestReviewTitleIsOnlyBusinessConstraint(t *testing.T) {
	ctx := t.Context()
	s, err := Open(filepath.Join(t.TempDir(), "title-only.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	roster := `{"actors":[{"id":1,"kind":"human","enabled":true},{"id":2,"kind":"human","enabled":true}],"squads":[]}`
	if _, err = s.ReadPlanning(ctx, roster); err != nil {
		t.Fatal(err)
	}
	issue := SaveRequirementInput{Title: "仅国内用户退款重试", State: "todo", EngineerID: 1, ProductActorID: 2}
	id, err := s.SaveRequirement(ctx, issue)
	if err != nil {
		t.Fatal(err)
	}
	var source string
	var version, state string
	if err = s.db.QueryRow(liveSource, id).Scan(&source, &version, &state); err != nil {
		t.Fatal(err)
	}
	submit := func(action, status, answer string) error {
		var rev int64
		if err = s.db.QueryRow("select value from preferences where key='planning_revision'").Scan(&rev); err != nil {
			t.Fatal(err)
		}
		q := map[string]any{"id": "q", "revision": 1, "question": "额外重试上限", "required": true, "answer": answer}
		e := map[string]any{"requirementId": id, "snapshot": source, "summary": "重试规则", "revision": 1, "action": action, "status": status, "questions": []any{q}, "productActorId": 2, "engineerId": 1, "local": true}
		b, err := json.Marshal(map[string]any{"expected": rev, "key": action, "profiles": map[string]any{}, "events": []any{e}})
		if err != nil {
			t.Fatal(err)
		}
		return s.CommitPlanning(ctx, string(b))
	}
	if err = submit("submit", "product", ""); err != nil {
		t.Fatal(err)
	}
	data, err := s.Workspace(ctx)
	if err != nil {
		t.Fatal(err)
	}
	issue.ID = id
	issue.Revision = data.Requirements[0].Revision
	issue.Title = "仅跨境用户退款重试"
	if _, err = s.SaveRequirement(ctx, issue); err != nil {
		t.Fatal(err)
	}
	if err = submit("confirm", "confirmed", "国内三次"); err == nil {
		t.Fatalf("old decision accepted after title-only change, original source %s", source)
	}
	if !strings.Contains(err.Error(), "标题") {
		t.Fatalf("wrong reason: %v", err)
	}
	var events int
	if err = s.db.QueryRow("select count(*) from planning_events").Scan(&events); err != nil || events != 1 {
		t.Fatal(events, err)
	}
}
