package spaces

import (
	"database/sql"
	"fmt"

	"railmark/lib/i18n"
)

// Deleted people and squads can still be referenced in older business data.
// An old file may predate any of these columns. Inspect only known fields.
func reserveHistory(db *sql.DB, s *Snapshot) error {
	reserve := func(query string) error {
		var high sql.NullInt64
		if err := db.QueryRow(query).Scan(&high); err != nil {
			return err
		}
		if high.Int64 >= 9007199254740991 {
			return mismatch
		}
		s.Next = max(s.Next, high.Int64+1)
		return nil
	}
	fields := map[string][]string{
		"requirements": {"squad_id", "assignee_actor_id", "product_actor_id", "engineer_id"},
		"versions":     {"owner_id"}, "business_lines": {"owner_id"}, "business_line_versions": {"owner_id"},
		"version_assignments":  {"actor_id", "squad_id"},
		"requirement_comments": {"body"}, "planning_events": {"body"}, "planning_ops": {"body"},
		"local_squads": {"body"}, "local_actors": {"body"},
	}
	for table, columns := range fields {
		for _, col := range columns {
			var exists bool
			if err := db.QueryRow("SELECT EXISTS(SELECT 1 FROM pragma_table_info(?) WHERE name=?)", table, col).Scan(&exists); err != nil {
				return err
			}
			if !exists {
				continue
			}
			query := fmt.Sprintf("SELECT max(%s) FROM %s", col, table)
			if col == "body" {
				query = fmt.Sprintf(`SELECT max(CASE WHEN j.type='integer' THEN j.atom ELSE cast(j.key AS INTEGER) END)
    FROM %s t, json_tree(t.body) j WHERE j.key IN ('actorId','assigneeActorId','productActorId',
    'engineerId','squadId','ownerId','replacementId','handoffSuccessorId','botActorId','authorId','receiverId')
    OR j.path IN ('$.mentions','$.actorIds') OR j.path LIKE '%%.mentions'
    OR (j.type='object' AND j.key GLOB '[0-9]*')`, table)
			}
			if err := reserve(query); err != nil {
				return i18n.Errorf("核对历史人员与小队编号：%w", err)
			}
		}
	}
	return nil
}
