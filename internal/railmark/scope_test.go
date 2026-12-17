package railmark

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
)

func TestScopeGuardsPlanningCommit(t *testing.T) {
	ctx := t.Context()
	s, err := Open(filepath.Join(t.TempDir(), "scopes.sqlite3"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	const roster = `{"actors":[{"id":1,"kind":"human","enabled":true},{"id":2,"kind":"human","enabled":true}],"squads":[]}`
	if _, err = s.ReadPlanning(ctx, roster); err != nil {
		t.Fatal(err)
	}
	id, err := s.SaveRequirement(ctx, SaveRequirementInput{Title: "重试", State: "todo", Scope: "国内"})
	if err != nil {
		t.Fatal(err)
	}
	child, err := s.SaveRequirement(ctx, SaveRequirementInput{Title: "子项", ParentID: id, State: "todo", Scope: "门店"})
	if err != nil {
		t.Fatal(err)
	}
	snapshot := func(scope, childScope string) string {
		raw, err := json.Marshal(map[string]any{"title": "重试", "scope": scope, "implementation": "", "acceptance": "", "children": []any{
			map[string]any{"id": child, "title": "子项", "scope": childScope, "implementation": "", "acceptance": ""}}})
		if err != nil {
			t.Fatal(err)
		}
		return string(raw)
	}
	commit := func(key, action, status, src string, rev int) error {
		var expected int
		if err := s.db.QueryRow("select value from preferences where key='planning_revision'").Scan(&expected); err != nil {
			t.Fatal(err)
		}
		body, err := json.Marshal(map[string]any{"key": key, "expected": expected, "profiles": map[string]any{}, "events": []any{
			map[string]any{"requirementId": id, "productActorId": 2, "engineerId": 1, "revision": rev, "action": action, "status": status, "snapshot": src, "local": true}}})
		if err != nil {
			t.Fatal(err)
		}
		return s.CommitPlanning(ctx, string(body))
	}
	old := snapshot("国内", "门店")
	if err := commit("submit", "submit", "product", old, 1); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec("update requirements set scope='全部渠道' where id=?", child); err != nil {
		t.Fatal(err)
	}
	latest := snapshot("国内", "全部渠道")
	for _, src := range []string{old, latest} {
		if err := commit("stale", "confirm", "confirmed", src, 1); err == nil || !strings.Contains(err.Error(), "变更") {
			t.Fatalf("invalid confirmation: %v", err)
		}
	}
	if err := commit("new", "submit", "product", latest, 2); err != nil {
		t.Fatal(err)
	}
	vid, err := s.SaveVersion(ctx, Version{Name: "核查", State: "open"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.db.Exec("update requirements set version_id=?", vid); err != nil {
		t.Fatal(err)
	}
	if _, err = s.db.Exec("update versions set state='released' where id=?", vid); err != nil {
		t.Fatal(err)
	}
	if err := commit("frozen", "confirm", "confirmed", latest, 2); err == nil || !strings.Contains(err.Error(), "已发布") {
		t.Fatal("frozen", err)
	}
	if _, err = s.db.Exec("update versions set state='open' where id=?", vid); err != nil {
		t.Fatal(err)
	}
	if err := commit("signed", "confirm", "confirmed", latest, 2); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec("update requirements set scope='跨境' where id=?", id); err != nil {
		t.Fatal(err)
	}
	if err := commit("continue", "continue", "continued", latest, 2); err == nil {
		t.Fatal("continued stale scope")
	}
	var n int
	if err := s.db.QueryRow("select count(*) from planning_events").Scan(&n); err != nil || n != 3 {
		t.Fatal(n, err)
	}
}
