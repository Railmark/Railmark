package spaces

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"railmark/internal/railmark"
)

func sample(name string) Snapshot {
	return Snapshot{Active: 108, Next: 116, Teams: []Team{{ID: 1, Name: "个人", Source: "local", Role: "owner"}, {ID: 108, Name: name + "研发", Source: "local", Role: "owner"}},
		Actors: []json.RawMessage{json.RawMessage(`{"id":115,"teamId":108,"kind":"human","enabled":true,"displayName":"` + name + `"}`)}, Squads: []json.RawMessage{}, Invites: []json.RawMessage{}, Workflows: []json.RawMessage{}}
}
func store(t *testing.T, root string, s Snapshot, id int64) *railmark.Store {
	t.Helper()
	db, err := Open(root, s, id, s.Key(id))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return db
}
func populate(t *testing.T, db *railmark.Store, ctx context.Context) {
	t.Helper()
	id, err := db.SaveRequirement(ctx, railmark.SaveRequirementInput{Title: "支付团队原需求-退款核对", State: "todo", AssigneeActorID: 115})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Discussion(ctx, id, `{"id":"a11bc6de-5223-42be-9ef2-6686f1aae888","body":"支付团队原评论"}`); err != nil {
		t.Fatal(err)
	}
}
func TestSeparateProfilesWithRecycledNumbers(t *testing.T) {
	root := t.TempDir()
	ctx := t.Context()
	old, err := Create(root, sample("小林"))
	if err != nil {
		t.Fatal(err)
	}
	db := store(t, root, old, 108)
	roster, _ := old.Roster(108)
	if _, err := db.ReadPlanning(ctx, roster); err != nil {
		t.Fatal(err)
	}
	populate(t, db, ctx)
	db.Close()
	for _, name := range []string{"小陈", "小周", "小林"} {
		fresh, err := Create(root, sample(name))
		if err != nil {
			t.Fatal(err)
		}
		if fresh.Key(108) == old.Key(108) {
			t.Fatal("reused identity")
		}
		if _, err := Open(root, fresh, 108, old.Key(108)); err == nil {
			t.Fatal("wrong key accepted")
		}
		for _, id := range []int64{1, 108} {
			db := store(t, root, fresh, id)
			ws, err := db.Workspace(ctx)
			if err != nil || len(ws.Requirements) != 0 {
				t.Fatal("old data exposed", err)
			}
			if _, err = db.Discussion(ctx, 1, ""); err == nil {
				t.Fatal("old comment exposed")
			}
		}
	}
	reopened, err := Load(root, old.Profile)
	if err != nil {
		t.Fatal(err)
	}
	db = store(t, root, reopened, 108)
	ws, err := db.Workspace(ctx)
	if err != nil || len(ws.Requirements) != 1 || ws.Requirements[0].AssigneeActorID != 115 {
		t.Fatal(err, ws)
	}
	comments, err := db.Discussion(ctx, 1, "")
	if err != nil || !strings.Contains(comments, "支付团队原评论") {
		t.Fatal(err, comments)
	}
	db.Close()
	if err = os.Rename(filepath.Join(root, old.Key(108)+".sqlite3"), filepath.Join(root, "moved")); err != nil {
		t.Fatal(err)
	}
	if _, err = Open(root, reopened, 108, reopened.Key(108)); err == nil {
		t.Fatal("missing database recreated")
	}
}
func TestLegacyRetryAndRecover(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "railmark-team-108.sqlite3")
	db, err := railmark.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	ctx := t.Context()
	if _, err = db.ReadPlanning(ctx, `{"actors":[{"id":115,"teamId":108,"displayName":"小林","kind":"human","enabled":true}],"squads":[]}`); err != nil {
		t.Fatal(err)
	}
	populate(t, db, ctx)
	db.Close()
	original, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	broken := filepath.Join(dir, "railmark.sqlite3")
	if err = os.WriteFile(broken, []byte("invalid database"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = Recover(dir, ""); err == nil {
		t.Fatal("accepted broken DB")
	}
	if err = os.Rename(broken, broken+".backup"); err != nil {
		t.Fatal(err)
	}
	choices, legacy, err := List(dir)
	if err != nil || !legacy || len(choices) != 0 {
		t.Fatal(choices, legacy, err)
	}
	bad, _ := json.Marshal(sample("小陈"))
	s, err := Recover(dir, string(bad))
	if err != nil {
		t.Fatal(err)
	}
	roster, _ := s.Roster(108)
	if strings.Contains(roster, "小陈") || !strings.Contains(roster, "小林") {
		t.Fatal(roster)
	}
	again, err := Recover(dir, "{")
	if err != nil || s.Profile != again.Profile {
		t.Fatal(err, again)
	}
	ws, err := store(t, dir, again, 108).Workspace(ctx)
	if err != nil || len(ws.Requirements) != 1 {
		t.Fatal(ws, err)
	}
	after, err := os.ReadFile(path)
	if err != nil || string(after) != string(original) {
		t.Fatal("original changed")
	}
}
func TestRejectReassignmentAndStaleRoster(t *testing.T) {
	dir := t.TempDir()
	s, err := Create(dir, sample("小林"))
	if err != nil {
		t.Fatal(err)
	}
	another := s
	another.Actors = sample("小陈").Actors
	if _, err := Save(dir, s, another); err == nil {
		t.Fatal("reassigned existing human")
	}
	dup := s
	dup.Actors = append(dup.Actors, dup.Actors[0])
	if _, err := Save(dir, s, dup); err == nil {
		t.Fatal("duplicate id")
	}
	another = s
	another.Actors = append(s.Actors, json.RawMessage(`{"id":116,"teamId":108,"displayName":"小林","kind":"human"}`))
	another.Next++
	if _, err := Save(dir, s, another); err != nil {
		t.Fatal(err)
	}
	if _, err := Save(dir, s, s); err == nil {
		t.Fatal("stale edit overwrote roster")
	}
}

func TestReplacedDatabaseAndDuplicateSquads(t *testing.T) {
	dir := t.TempDir()
	s := sample("同名")
	row := json.RawMessage(`{"id":22,"teamId":108,"actorIds":[115]}`)
	s.Squads = []raw{row, row}
	if _, err := Create(dir, s); err == nil {
		t.Fatal("duplicate squads accepted")
	}
	s.Squads = s.Squads[:1]
	p, err := Create(dir, s)
	if err != nil {
		t.Fatal(err)
	}
	file := func(id int64) string { return filepath.Join(dir, p.Key(id)+".sqlite3") }
	if err = os.Rename(file(1), file(1)+".old"); err != nil {
		t.Fatal(err)
	}
	if err = os.Rename(file(108), file(1)); err != nil {
		t.Fatal(err)
	}
	if _, err = Open(dir, p, 1, p.Key(1)); err == nil {
		t.Fatal("database identity ignored")
	}
}

func TestRepairMissingOrBrokenCatalogEntry(t *testing.T) {
	dir := t.TempDir()
	p, err := Create(dir, sample("小林"))
	if err != nil {
		t.Fatal(err)
	}
	if err = os.Rename(filepath.Join(dir, "railmark-catalog.sqlite3"), filepath.Join(dir, "old.catalog")); err != nil {
		t.Fatal(err)
	}
	for attempt := 0; attempt < 2; attempt++ {
		choices, _, err := List(dir)
		if err != nil || len(choices) != 1 || !choices[0].Recoverable || choices[0].Profile != p.Profile {
			t.Fatal(choices, err)
		}
		recovered, err := Repair(dir, p.Profile)
		if err != nil || recovered.Key(108) != p.Key(108) {
			t.Fatal(err)
		}
		if attempt == 0 {
			db, err := catalog(dir)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = db.Exec("UPDATE profiles SET snapshot='{'"); err != nil {
				t.Fatal(err)
			}
			db.Close()
		}
	}
}
