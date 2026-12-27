package sqlite

import (
	"database/sql"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func TestReplaceRequirementsTable(t *testing.T) {
	for _, tc := range []struct {
		name     string
		legacy   int
		conflict bool
	}{
		{"restore off", 0, false},
		{"preserve on", 1, false},
		{"rollback on index conflict", 0, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "swap.sqlite3"))
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			db.SetMaxOpenConns(1)
			if _, err := db.Exec(`
				PRAGMA legacy_alter_table = ` + strconv.Itoa(tc.legacy) + `;
				CREATE TABLE requirements(title TEXT);
				INSERT INTO requirements VALUES ('original');
				CREATE UNIQUE INDEX unique_title ON requirements(title);
				CREATE TRIGGER guard_title BEFORE INSERT ON requirements
				WHEN new.title='' BEGIN SELECT raise(ABORT,'empty title'); END;
			`); err != nil {
				t.Fatal(err)
			}
			tx, err := db.Begin()
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback()
			if _, err := tx.Exec(`
				CREATE TABLE requirements_new(title TEXT);
				INSERT INTO requirements_new VALUES ('replacement');
				INSERT INTO requirements_new SELECT 'replacement' WHERE ?;
			`, tc.conflict); err != nil {
				t.Fatal(err)
			}
			err = replaceRequirementsTable(tx)
			want := "replacement"
			if tc.conflict {
				if err == nil || !strings.Contains(err.Error(), "UNIQUE constraint failed") {
					t.Fatalf("expected index creation failure, got %v", err)
				}
				if err := tx.Rollback(); err != nil {
					t.Fatal(err)
				}
				want = "original"
			} else {
				if err != nil {
					t.Fatal(err)
				}
				if err := tx.Commit(); err != nil {
					t.Fatal(err)
				}
			}
			var legacy int
			if err := db.QueryRow("PRAGMA legacy_alter_table").Scan(&legacy); err != nil || legacy != tc.legacy {
				t.Fatalf("legacy_alter_table = %d, want %d, err = %v", legacy, tc.legacy, err)
			}
			var title string
			if err := db.QueryRow("SELECT title FROM requirements").Scan(&title); err != nil || title != want {
				t.Fatalf("title = %q, want %q, err = %v", title, want, err)
			}
			if _, err := db.Exec("INSERT INTO requirements VALUES (?)", want); err == nil || !strings.Contains(err.Error(), "UNIQUE constraint failed") {
				t.Fatalf("expected unique index to reject duplicate, got %v", err)
			}
			if _, err := db.Exec("INSERT INTO requirements VALUES ('')"); err == nil || !strings.Contains(err.Error(), "empty title") {
				t.Fatalf("expected trigger to reject empty title, got %v", err)
			}
		})
	}
}

func TestOpenUpgradesRequirementsWithReopenHandoffs(t *testing.T) {
	// Recreate the old category constraint before installing the real planning triggers.
	oldCategories := strings.Replace(SchemaSQL, "'business', 'fix', 'technical', 'experience'", "'business', 'technical'", 1)
	requiredVersion := strings.Replace(oldCategories, "version_id INTEGER REFERENCES versions(id)", "version_id INTEGER NOT NULL REFERENCES versions(id)", 1)
	if oldCategories == SchemaSQL || requiredVersion == oldCategories {
		t.Fatal("could not recreate legacy requirements constraints")
	}
	for name, schema := range map[string]string{
		"old categories":                      oldCategories,
		"old categories and required version": requiredVersion,
	} {
		t.Run(name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "legacy.sqlite3")
			createLegacyPlanningDB(t, path, schema)
			checkUpgradedPlanningDB(t, path)
		})
	}
}

func createLegacyPlanningDB(t *testing.T, path, schema string) {
	t.Helper()
	legacy, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer legacy.Close()
	tx, err := legacy.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if _, err := tx.Exec(schema); err != nil {
		t.Fatal(err)
	}
	if err := migratePlanning(tx); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(`
		INSERT INTO versions (id,name,state) VALUES (7,'V7','released');
		INSERT INTO requirements (id,version_id,issue_key,parent_id,title,category,state,updated_at,body_document,revision,engineer_id,product_actor_id)
		VALUES (1,7,'RM-1',NULL,'旧需求','business','done','2026-12-01','{"type":"doc"}',17,1,2),
		       (2,7,'RM-2',1,'子任务','technical','todo','2026-12-01','',3,NULL,NULL);
		INSERT INTO requirement_comments (requirement_id,id,body) VALUES (2,'c1','原评论');
		INSERT INTO local_actors (id,body) VALUES (2,'{"kind":"human","enabled":true}');
		INSERT INTO planning_events (requirement_id,body)
		VALUES (1,'{"status":"confirmed","engineerId":1,"productActorId":2}');
	`); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	if err := legacy.Close(); err != nil {
		t.Fatal(err)
	}
}

func checkUpgradedPlanningDB(t *testing.T, path string) {
	t.Helper()
	for round := 1; round <= 2; round++ {
		db, err := Open(path)
		if err != nil {
			t.Fatalf("Open #%d: %v", round, err)
		}
		t.Cleanup(func() { db.Close() })
		var retained int
		err = db.QueryRow(`
			SELECT count(*) FROM requirements p
			JOIN requirements c ON c.parent_id=p.id AND c.version_id=p.version_id
			JOIN requirement_comments m ON m.requirement_id=c.id
			WHERE p.issue_key='RM-1' AND p.version_id=7 AND p.category='business'
			AND p.body_document='{"type":"doc"}' AND p.revision=17
			AND c.issue_key='RM-2' AND c.category='technical' AND c.revision=3
			AND m.id='c1' AND m.body='原评论'
		`).Scan(&retained)
		if err != nil || retained != 1 {
			t.Fatalf("Open #%d: retained issue links and comments = %d, err = %v", round, retained, err)
		}
		if err := db.QueryRow("SELECT count(*) FROM pragma_foreign_key_check").Scan(&retained); err != nil || retained != 0 {
			t.Fatalf("Open #%d: foreign key violations = %d, err = %v", round, retained, err)
		}
		if round == 1 {
			if _, err := db.Exec(`
				INSERT INTO requirements (title,category,state,updated_at)
				VALUES ('修复','fix','todo','2026-12-02'), ('体验','experience','todo','2026-12-02')
			`); err != nil {
				t.Fatal(err)
			}
		} else {
			err = db.QueryRow("SELECT count(*) FROM requirements WHERE version_id IS NULL AND category IN ('fix','experience')").Scan(&retained)
			if err != nil || retained != 2 {
				t.Fatalf("new categories after reopening = %d, err = %v", retained, err)
			}
			if _, err := db.Exec("UPDATE versions SET state='open' WHERE id=7"); err != nil {
				t.Fatal(err)
			}
			err = db.QueryRow(`
				SELECT count(*) FROM planning_events e JOIN requirements r ON e.requirement_id=r.id
				WHERE r.id=1 AND r.engineer_id IS NULL AND r.product_actor_id=2 AND r.revision=18
				AND e.body->>'action'='transfer' AND e.body->>'resumeStatus'='confirmed'
			`).Scan(&retained)
			if err != nil || retained != 1 {
				t.Fatalf("handoff transfers = %d, err = %v", retained, err)
			}
		}
		if err := db.Close(); err != nil {
			t.Fatal(err)
		}
	}
}
