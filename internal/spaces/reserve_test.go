package spaces

import (
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"railmark/internal/railmark"
)

func TestReserveReferencesWhenLastActorAndSquadRemoved(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "railmark.sqlite3")
	st, err := railmark.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = st.SaveRequirement(t.Context(), railmark.SaveRequirementInput{Title: "旧任务", State: "todo"}); err != nil {
		t.Fatal(err)
	}
	st.Close()
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`UPDATE requirements SET assignee_actor_id=115, squad_id=116;
 INSERT INTO planning_ops VALUES('profiles','{"117":{"displayName":"被移除的人"}}');
 INSERT INTO requirement_comments(requirement_id,id,body) VALUES(1,'legacy','{"mentions":[118]}')`)
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	s, err := Recover(dir, "")
	if err != nil {
		t.Fatal(err)
	}
	if s.Next <= 118 {
		t.Fatal("would reassign a historical reference", s.Next)
	}
}

func TestOlderCatalogCannotSupersedeNewerCopy(t *testing.T) {
	dir := t.TempDir()
	p, err := Create(dir, sample("小林"))
	if err != nil {
		t.Fatal(err)
	}
	q := p
	q.Active = 1
	if _, err := Save(dir, p, q); err != nil {
		t.Fatal(err)
	}
	db, err := catalog(dir)
	if err != nil {
		t.Fatal(err)
	}
	stale, _ := json.Marshal(p)
	if _, err = db.Exec("UPDATE main.profiles SET snapshot=?,revision=?", string(stale), p.Revision); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if _, err := Load(dir, p.Profile); err == nil {
		t.Fatal("resumed stale catalog")
	}
	if _, err := Save(dir, p, p); err == nil {
		t.Fatal("replaced newer copy")
	}
	choices, _, err := List(dir)
	if err != nil || len(choices) != 1 || !choices[0].Recoverable {
		t.Fatal(choices, err)
	}
	got, err := Repair(dir, p.Profile)
	if err != nil || got.Active != 1 || got.Revision != 2 {
		t.Fatal(got, err)
	}
}

func TestBrokenCopyAndEqualVersionFork(t *testing.T) {
	dir := t.TempDir()
	s, err := Create(dir, sample("小林"))
	if err != nil {
		t.Fatal(err)
	}
	db, err := catalog(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec("UPDATE recovery.profiles SET snapshot='{'"); err != nil {
		t.Fatal(err)
	}
	options, _, err := List(dir)
	if err != nil || len(options) != 1 || !options[0].Recoverable {
		t.Fatal(options, err)
	}
	if _, err := Repair(dir, s.Profile); err != nil {
		t.Fatal(err)
	}
	if _, err := Load(dir, s.Profile); err != nil {
		t.Fatal(err)
	}
	s.Active = 1
	raw, _ := json.Marshal(s)
	if _, err = db.Exec("UPDATE recovery.profiles SET snapshot=?", string(raw)); err != nil {
		t.Fatal(err)
	}
	if _, err := Load(dir, s.Profile); err == nil {
		t.Fatal("conflicting copies selected")
	}
	if _, err := Repair(dir, s.Profile); err == nil {
		t.Fatal("conflicting copies overwritten")
	}
}

func TestDamagedCatalogFileNeverReplacesHealthyCounterpart(t *testing.T) {
	for _, file := range []string{"railmark-catalog.sqlite3", "railmark-directory-copy.sqlite3"} {
		t.Run(file, func(t *testing.T) {
			dir := t.TempDir()
			p, err := Create(dir, sample("小林"))
			if err != nil {
				t.Fatal(err)
			}
			if err = os.WriteFile(filepath.Join(dir, file), []byte("damaged"), 0600); err != nil {
				t.Fatal(err)
			}
			if _, err = Load(dir, p.Profile); err == nil {
				t.Fatal("opened despite damage")
			}
			if !HasDamage(dir) {
				t.Fatal("no repair offered")
			}
			if err = PreserveDamaged(dir); err != nil {
				t.Fatal(err)
			}
			copies, err := filepath.Glob(filepath.Join(dir, "damaged-*", file))
			if err != nil || len(copies) != 1 {
				t.Fatal(err, copies)
			}
			preserved, err := os.ReadFile(copies[0])
			if err != nil || string(preserved) != "damaged" {
				t.Fatal(err)
			}
			if restored, err := Repair(dir, p.Profile); err != nil || restored.Key(108) != p.Key(108) {
				t.Fatal(err)
			}
		})
	}
}
