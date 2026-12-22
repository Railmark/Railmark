package railmark

import (
	"fmt"
	"path/filepath"
	"testing"
)

func TestPoolTreeReopens(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "old.db")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	in := SaveRequirementInput{Title: "退款重试", State: "backlog", Direction: "支付"}
	id, err := s.SaveRequirement(ctx, in)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.QuickCreateSubIssue(ctx, id, "保护", "none", "小林", 0, 1); err != nil {
		t.Fatal(err)
	}
	s.Close()
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ws, err := s.Workspace(ctx)
	if err != nil || len(ws.Requirements) != 2 || len(ws.Versions) != 0 {
		t.Fatal(ws, err)
	}
	for _, r := range ws.Requirements {
		if r.VersionID != 0 || r.Direction != "支付" {
			t.Fatal(r)
		}
	}
	var count int
	if err = s.db.QueryRow("SELECT count(*) FROM requirements WHERE version_id IS NULL").Scan(&count); err != nil || count != 2 {
		t.Fatal(err, count)
	}
}

func TestPlanningTx(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ctx := t.Context()
	if _, err = s.ReadPlanning(ctx, `{"actors":[{"id":17,"kind":"human","enabled":true}],"squads":[]}`); err != nil {
		t.Fatal(err)
	}
	failed := `{"expected":0,"key":"invalid","profiles":{},"lines":[{"id":1,"name":"支付"}],"goals":[{"versionId":3,"businessLineId":1}]}`
	if err := s.CommitPlanning(ctx, failed); err == nil {
		t.Fatal("missing version accepted")
	}
	good := `{"expected":0,"key":"good","profiles":{},"lines":[{"id":1,"name":"支付","description":"","tone":"blue","ownerId":17,"archivedAt":""}]}`
	for range 2 {
		if err = s.CommitPlanning(ctx, good); err != nil {
			t.Fatal(err)
		}
	}
	if err = s.CommitPlanning(ctx, failed); err == nil {
		t.Fatal("stale accepted")
	}
	if _, err = s.SaveRequirement(ctx, SaveRequirementInput{Title: "退款", BusinessLineID: 1, AssigneeActorID: 17, State: "todo"}); err != nil {
		t.Fatal(err)
	}
	ws, err := s.Workspace(ctx)
	if err != nil || ws.Requirements[0].AssigneeActorID != 17 || ws.Requirements[0].Direction != "支付" {
		t.Fatal(ws, err)
	}
}

func TestCancelEndsDesktopReview(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ctx := t.Context()
	id, err := s.SaveRequirement(ctx, SaveRequirementInput{Title: "退款", State: "todo"})
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.db.Exec("insert into planning_events(requirement_id,body) values(?,?)", id, `{"status":"product","revision":1,"requirementId":1,"local":true}`)
	if err != nil {
		t.Fatal(err)
	}
	ws, err := s.UpdateRequirementState(ctx, id, "canceled", 1)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.UpdateRequirementState(ctx, id, "todo", ws.Requirements[0].Revision); err != nil {
		t.Fatal(err)
	}
	var status string
	if err := s.db.QueryRow("select body->>'status' from planning_events order by id desc limit 1").Scan(&status); err != nil || status != "canceled" {
		t.Fatal(status, err)
	}
}

func TestRequirementPlannedSlotTimePersistence(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ctx := t.Context()
	id, err := s.SaveRequirement(ctx, SaveRequirementInput{
		Title: "退款时段排期", State: "todo",
		PlannedDate: "2026-12-16", PlannedStartTime: "10:00", PlannedEndTime: "12:00",
	})
	if err != nil {
		t.Fatal(err)
	}
	ws, err := s.Workspace(ctx)
	if err != nil || len(ws.Requirements) != 1 {
		t.Fatal(ws, err)
	}
	if ws.Requirements[0].PlannedStartTime != "10:00" || ws.Requirements[0].PlannedEndTime != "12:00" {
		t.Fatalf("unexpected slot times after SaveRequirement: %+v", ws.Requirements[0])
	}
	delta := `{"expected":1,"key":"slot-update","message":"调整需求规划","profiles":{},"issues":[{"id":` + fmt.Sprint(id) + `,"versionId":0,"direction":"","businessLineId":0,"assignee":"","assigneeActorId":0,"squadId":0,"plannedDate":"2026-12-17","plannedStartTime":"14:00","plannedEndTime":"15:30","productActorId":0,"engineerId":0,"updatedAt":"2026-12-16T00:00:00Z"}]}`
	if err := s.CommitPlanning(ctx, delta); err != nil {
		t.Fatal(err)
	}
	ws, err = s.Workspace(ctx)
	if err != nil {
		t.Fatal(err)
	}
	r := ws.Requirements[0]
	if r.PlannedDate != "2026-12-17" || r.PlannedStartTime != "14:00" || r.PlannedEndTime != "15:30" {
		t.Fatalf("unexpected slot times after CommitPlanning: %+v", r)
	}
}
