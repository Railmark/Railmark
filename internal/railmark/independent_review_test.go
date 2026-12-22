package railmark

import (
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
)

func TestIndependentLegacyConcurrentTitle(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "legacy.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(schema + "INSERT INTO versions(id,name,state) VALUES (1,'V1','open'); INSERT INTO requirements(id,version_id,title,direction,state,updated_at) VALUES(1,1,'未归属旧需求','','todo','2026-11-17');"); err != nil {
		t.Fatal(err)
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	r, err := s.Workspace(ctx)
	if err != nil {
		t.Fatal(err)
	}
	item := r.Requirements[0]
	draft := SaveRequirementInput{ID: item.ID, VersionID: item.VersionID, Title: "新标题", State: item.State, Revision: item.Revision}
	if _, err = s.UpdateRequirementState(ctx, item.ID, "testing", item.Revision); err != nil {
		t.Fatal(err)
	}
	updated, err := s.Workspace(ctx)
	if err != nil {
		t.Fatal(err)
	}
	_, saveErr := s.SaveRequirement(ctx, draft)
	after, err := s.Workspace(ctx)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("start=%d, after concurrent change=%d %s, stale save err=%v, after stale save=%d %s", item.Revision, updated.Requirements[0].Revision, updated.Requirements[0].State, saveErr, after.Requirements[0].Revision, after.Requirements[0].State)
	if after.Requirements[0].State != "testing" {
		t.Fatal("stale migration-era draft reverted state")
	}

	if item.Revision < 1 || updated.Requirements[0].Revision <= item.Revision || after.Requirements[0].Revision != updated.Requirements[0].Revision ||
		saveErr == nil || !strings.Contains(saveErr.Error(), "修订冲突") {
		t.Fatal("missing or ineffective optimistic check", saveErr)
	}
	draft.Revision = 0
	if _, err = s.SaveRequirement(ctx, draft); err == nil || !strings.Contains(err.Error(), "修订冲突") {
		t.Fatal("missing revision was accepted", err)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	again, err := reopened.Workspace(ctx)
	if err != nil || again.Requirements[0].Revision != after.Requirements[0].Revision || again.Requirements[0].State != "testing" {
		t.Fatal("migration not idempotent", again, err)
	}
	draft.Revision, draft.State = again.Requirements[0].Revision, again.Requirements[0].State
	if _, err = reopened.SaveRequirement(ctx, draft); err != nil {
		t.Fatal(err)
	}
	saved, err := reopened.Workspace(ctx)
	if err != nil || saved.Requirements[0].State != "testing" || saved.Requirements[0].Title != "新标题" || saved.Requirements[0].Revision <= draft.Revision {
		t.Fatal(saved, err)
	}
}
