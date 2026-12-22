package railmark

import (
	"encoding/json"
	"path/filepath"
	"testing"
)

func TestDesktopPlanningTransport(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "transport.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	for _, seed := range []bool{false, true} {
		if seed {
			if _, err := s.SaveRequirement(t.Context(), SaveRequirementInput{Title: "支付重试", Direction: "支付", State: "todo"}); err != nil {
				t.Fatal(err)
			}
		}
		body, err := s.ReadPlanning(t.Context(), `{"actors":[],"squads":[]}`)
		if err != nil {
			t.Fatal(err)
		}
		var data struct {
			Planning struct {
				Lines, Goals, Assignments, Handoffs []map[string]any
				Profiles                            map[string]any
			}
		}
		if err := json.Unmarshal([]byte(body), &data); err != nil {
			t.Fatal(err, body)
		}
		p := data.Planning
		if p.Lines == nil || p.Goals == nil || p.Assignments == nil || p.Handoffs == nil || p.Profiles == nil {
			t.Fatal("wrong shape", body)
		}
		if seed && (len(p.Lines) != 1 || p.Lines[0]["name"] != "支付") {
			t.Fatal("missing line", body)
		}
	}
}

func TestDesktopCommitAndReloadPlanning(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "workspace.sqlite3")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	const roster = `{"actors":[{"id":1,"enabled":true,"kind":"human"},{"id":2,"enabled":true,"kind":"human"}],"squads":[]}`
	if _, err = s.ReadPlanning(ctx, roster); err != nil {
		t.Fatal(err)
	}
	if _, err = s.SaveVersion(ctx, Version{Name: "V1", State: "open"}); err != nil {
		t.Fatal(err)
	}
	id, err := s.SaveRequirement(ctx, SaveRequirementInput{Title: "退款", Direction: "支付", AssigneeActorID: 1, ProductActorID: 2, State: "todo"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.QuickCreateSubIssue(ctx, id, "保护", "none", "", 0, 1); err != nil {
		t.Fatal(err)
	}
	raw, err := s.ReadPlanning(ctx, roster)
	if err != nil {
		t.Fatal(err)
	}
	var snapshot struct {
		Workspace
		Planning struct {
			Revision                            int64
			Lines, Goals, Assignments, Handoffs []map[string]any
			Profiles                            map[string]any
		}
	}
	if err = json.Unmarshal([]byte(raw), &snapshot); err != nil {
		t.Fatal(err)
	}
	var source string
	var versionState, reqState string
	if err = s.db.QueryRowContext(ctx, liveSource, id).Scan(&source, &versionState, &reqState); err != nil {
		t.Fatal(err)
	}
	for i := range snapshot.Requirements {
		snapshot.Requirements[i].VersionID = 1
	}
	delta := map[string]any{"expected": snapshot.Planning.Revision, "key": "move", "profiles": map[string]any{"1": map[string]any{"displayName": "小林", "enabled": true}},
		"issues": snapshot.Requirements, "message": "本地记录", "goals": []any{map[string]any{"businessLineId": 1, "versionId": 1, "ownerId": 1, "goal": "重试"}},
		"assignments": []any{map[string]any{"id": 1, "actorId": 1, "versionId": 1, "role": "研发", "revision": 1, "startDate": "2027-01-01", "endDate": "2027-01-20", "percent": 60}},
		"events":      []any{map[string]any{"requirementId": id, "engineerId": 1, "productActorId": 2, "action": "submit", "snapshot": source, "status": "product", "revision": 1, "local": true, "questions": []any{map[string]any{"id": "q", "revision": 1}}}}}
	body, err := json.Marshal(delta)
	if err != nil {
		t.Fatal(err)
	}
	if err = s.CommitPlanning(ctx, string(body)); err != nil {
		t.Fatal(err)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	raw, err = s.ReadPlanning(ctx, roster)
	if err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal([]byte(raw), &snapshot); err != nil {
		t.Fatal(err, raw)
	}
	p := snapshot.Planning
	if len(p.Assignments) != 1 || len(p.Goals) != 1 || len(p.Handoffs) != 1 || len(p.Profiles) != 1 || p.Handoffs[0]["status"] != "product" {
		t.Fatal(raw)
	}
	for _, r := range snapshot.Requirements {
		if r.VersionID != 1 || r.BusinessLineID != 1 {
			t.Fatal(r)
		}
	}
}

func TestDesktopCapacitySourcesSurviveReopen(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "sources.db")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	const roster = `{"actors":[{"id":17,"kind":"human","enabled":true}],"squads":[]}`
	if _, err = s.ReadPlanning(ctx, roster); err != nil {
		t.Fatal(err)
	}
	type source struct {
		ID        int64  `json:"id"`
		VersionID int64  `json:"versionId"`
		ActorID   int64  `json:"actorId"`
		Revision  int64  `json:"revision"`
		Role      string `json:"role"`
		StartDate string `json:"startDate"`
		EndDate   string `json:"endDate"`
		Percent   int    `json:"percent"`
	}
	want := map[int64]source{}
	for i, name := range []string{"V1", "V2", "V3"} {
		start, end := "2027-01-01", "2027-01-10"
		id, err := s.SaveVersion(ctx, Version{Name: name, State: "open", StartDate: start, ReleaseDate: end})
		if err != nil {
			t.Fatal(err)
		}
		pct := 60
		if i == 1 {
			end = "2027-01-05"
			pct = 50
		}
		if i == 2 {
			start = "2027-01-06"
			pct = 50
		}
		want[id] = source{id, id, 17, 1, "研发", start, end, pct}
	}
	var revision int
	if err = s.db.QueryRow("select value from preferences where key='planning_revision'").Scan(&revision); err != nil {
		t.Fatal(err)
	}
	list := make([]source, 0, len(want))
	for _, row := range want {
		list = append(list, row)
	}
	delta, err := json.Marshal(map[string]any{"key": "sources", "expected": revision, "profiles": map[string]any{}, "assignments": list})
	if err != nil {
		t.Fatal(err)
	}
	if err = s.CommitPlanning(ctx, string(delta)); err != nil {
		t.Fatal(err)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	re, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer re.Close()
	raw, err := re.ReadPlanning(ctx, roster)
	if err != nil {
		t.Fatal(err)
	}
	var data struct {
		Planning struct{ Assignments []source }
	}
	if err = json.Unmarshal([]byte(raw), &data); err != nil {
		t.Fatal(err)
	}
	if len(data.Planning.Assignments) != 3 {
		t.Fatal(data)
	}
	for _, got := range data.Planning.Assignments {
		if got != want[got.VersionID] {
			t.Fatalf("lost assignment source: %+v", got)
		}
		delete(want, got.VersionID)
	}
}
