package sqlite

import (
	"database/sql"
	"fmt"
	"regexp"
	"strings"

	"railmark/lib/i18n"
)

func expandRequirementConstraints(db *sql.DB) error {
	var ddl string
	err := db.QueryRow("SELECT sql FROM sqlite_master WHERE name='requirements' AND type='table'").Scan(&ddl)
	if err == sql.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	pattern := regexp.MustCompile("(?i)version_id\\s+integer\\s+not\\s+null")
	// Retain the original columns and their order, including planning and document fields.
	category := regexp.MustCompile(`(?i)category\s+IN\s*\(\s*''\s*,\s*'business'\s*,\s*'technical'\s*\)`)
	if !pattern.MatchString(ddl) && !category.MatchString(ddl) {
		return nil
	}
	if _, err := db.Exec("PRAGMA foreign_keys = OFF"); err != nil {
		return err
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	def := pattern.ReplaceAllString(ddl[strings.Index(ddl, "("):], "version_id INTEGER")
	def = category.ReplaceAllString(def, "category IN ('', 'business', 'fix', 'technical', 'experience')")
	if _, err := tx.Exec("CREATE TABLE requirements_new " + def); err != nil {
		return err
	}
	if _, err := tx.Exec("INSERT INTO requirements_new SELECT * FROM requirements"); err != nil {
		return err
	}
	if err := replaceRequirementsTable(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func migratePlanning(tx *sql.Tx) error {
	_, err := tx.Exec(`
 CREATE TABLE IF NOT EXISTS business_lines(id INTEGER PRIMARY KEY,name TEXT NOT NULL COLLATE NOCASE UNIQUE,description TEXT DEFAULT '',tone TEXT DEFAULT 'indigo',owner_id INTEGER,archived_at TEXT DEFAULT '');
 CREATE TABLE IF NOT EXISTS business_line_versions(business_line_id INTEGER NOT NULL REFERENCES business_lines(id),version_id INTEGER NOT NULL REFERENCES versions(id),goal TEXT DEFAULT '',owner_id INTEGER,PRIMARY KEY(business_line_id,version_id));
 CREATE TABLE IF NOT EXISTS version_assignments(id INTEGER PRIMARY KEY,version_id INTEGER REFERENCES versions(id),actor_id INTEGER NOT NULL,start_date TEXT,end_date TEXT,percent INTEGER,revision INTEGER NOT NULL,role TEXT,squad_id INTEGER,
 CHECK ((start_date='' AND end_date='' AND percent=0) OR (start_date<>'' AND start_date<=end_date AND percent BETWEEN 1 AND 100)));
 CREATE UNIQUE INDEX IF NOT EXISTS assignment_window ON version_assignments(version_id,actor_id,start_date);
 CREATE INDEX IF NOT EXISTS assignment_actor ON version_assignments(actor_id,start_date,end_date);
 CREATE TABLE IF NOT EXISTS requirement_comments(seq INTEGER PRIMARY KEY,requirement_id INTEGER NOT NULL REFERENCES requirements(id),id TEXT NOT NULL,body TEXT NOT NULL,UNIQUE(requirement_id,id));
 CREATE INDEX IF NOT EXISTS comment_order ON requirement_comments(requirement_id,seq);
 CREATE TABLE IF NOT EXISTS local_actors(id INTEGER PRIMARY KEY,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS local_squads(id INTEGER PRIMARY KEY,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS planning_events(id INTEGER PRIMARY KEY,requirement_id INTEGER REFERENCES requirements(id),body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS planning_ops(id TEXT PRIMARY KEY,body TEXT NOT NULL);
 INSERT OR IGNORE INTO preferences(key,value) VALUES('planning_revision',0);`)
	if err != nil {
		return err
	}
	for table, fields := range map[string][]string{"versions": {"owner_id INTEGER", "revision INTEGER DEFAULT 0"}, "requirements": {"body_document TEXT NOT NULL DEFAULT ''", "business_line_id INTEGER REFERENCES business_lines(id)", "assignee_actor_id INTEGER", "engineer_id INTEGER", "product_actor_id INTEGER", "planned_date TEXT", "planned_start_time TEXT", "planned_end_time TEXT", "revision INTEGER NOT NULL DEFAULT 1"}} {
		cols, err := tableColumns(tx, table)
		if err != nil {
			return err
		}
		for _, field := range fields {
			if !cols[strings.Fields(field)[0]] {
				if _, err := tx.Exec("ALTER TABLE " + table + " ADD COLUMN " + field); err != nil {
					return err
				}
			}
		}
	}
	_, err = tx.Exec(`
 CREATE TRIGGER IF NOT EXISTS close_canceled AFTER UPDATE OF state ON requirements WHEN new.state='canceled' AND old.state<>'canceled'
 BEGIN
 INSERT INTO planning_events(requirement_id,body)
 SELECT new.id,json_set(body,'$.status','canceled','$.action','cancel','$.actorId',0,'$.actorName','本地记录','$.createdAt',new.updated_at)
 FROM planning_events WHERE id=(SELECT max(id) FROM planning_events WHERE requirement_id=new.id)
 AND body->>'status' NOT IN ('continued','canceled');
 END;
 CREATE INDEX IF NOT EXISTS planning_history ON planning_events(requirement_id,id);
 UPDATE requirements SET revision=1 WHERE revision IS NULL OR revision<1;
 UPDATE versions SET revision=1 WHERE revision IS NULL OR revision<1;
 CREATE TRIGGER IF NOT EXISTS requirement_initial_revision AFTER INSERT ON requirements WHEN new.revision IS NULL OR new.revision<1
 BEGIN UPDATE requirements SET revision=1 WHERE id=new.id; END;
 CREATE TRIGGER IF NOT EXISTS version_initial_revision AFTER INSERT ON versions WHEN new.revision IS NULL OR new.revision<1
 BEGIN UPDATE versions SET revision=1 WHERE id=new.id; END;
 DROP TRIGGER IF EXISTS requirement_revision;
 CREATE TRIGGER requirement_revision AFTER UPDATE ON requirements
 WHEN new.revision=old.revision AND (
  new.version_id IS NOT old.version_id OR new.title IS NOT old.title OR new.category IS NOT old.category OR
  new.direction IS NOT old.direction OR new.business_line_id IS NOT old.business_line_id OR new.state IS NOT old.state OR
  new.background IS NOT old.background OR new.implementation IS NOT old.implementation OR new.scope IS NOT old.scope OR
  new.body_document IS NOT old.body_document OR new.acceptance IS NOT old.acceptance OR new.source_url IS NOT old.source_url OR new.issue_key IS NOT old.issue_key OR
  new.parent_id IS NOT old.parent_id OR new.priority IS NOT old.priority OR new.assignee IS NOT old.assignee OR
  new.assignee_actor_id IS NOT old.assignee_actor_id OR new.engineer_id IS NOT old.engineer_id OR
  new.product_actor_id IS NOT old.product_actor_id OR new.planned_date IS NOT old.planned_date OR
  new.planned_start_time IS NOT old.planned_start_time OR new.planned_end_time IS NOT old.planned_end_time OR
  new.labels IS NOT old.labels OR new.sort_order IS NOT old.sort_order OR new.squad_id IS NOT old.squad_id OR
  new.workflow_id IS NOT old.workflow_id
 )
 BEGIN UPDATE requirements SET revision=revision+1 WHERE id=new.id; END;
 CREATE TRIGGER IF NOT EXISTS version_revision AFTER UPDATE ON versions WHEN new.revision=old.revision BEGIN UPDATE versions SET revision=revision+1 WHERE id=new.id; END;
 INSERT OR IGNORE INTO business_lines(name) SELECT DISTINCT trim(direction) FROM requirements WHERE business_line_id IS NULL AND trim(direction)<>'';
 UPDATE requirements SET business_line_id=(SELECT id FROM business_lines WHERE name=trim(requirements.direction)) WHERE business_line_id IS NULL AND trim(direction)<>'';
 INSERT OR IGNORE INTO business_line_versions(business_line_id,version_id) SELECT business_line_id,version_id FROM requirements WHERE parent_id IS NULL AND version_id IS NOT NULL AND business_line_id IS NOT NULL;`)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(reopenHandoffs); err != nil {
		return err
	}
	for _, table := range []string{"requirements", "versions", "deliveries"} {
		for _, op := range []string{"INSERT", "UPDATE", "DELETE"} {
			stmt := fmt.Sprintf("CREATE TRIGGER IF NOT EXISTS revision_%s_%s AFTER %s ON %s BEGIN UPDATE preferences SET value=value+1 WHERE key='planning_revision'; END", table, op, op, table)
			if _, err = tx.Exec(stmt); err != nil {
				return err
			}
		}
	}
	var n int
	if err := tx.QueryRow("SELECT count(*) FROM pragma_foreign_key_check").Scan(&n); err != nil {
		return err
	}
	if n != 0 {
		return i18n.Errorf("发现 %d 个外键错误", n)
	}
	return nil
}
