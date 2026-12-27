package railmark

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"railmark/internal/store/sqlite"
	"railmark/lib/i18n"
)

type collabAction struct {
	Action, ID, Token, Owner string
	Revision                 int64
	Snapshot                 json.RawMessage
}

func (s *Store) CollabLedger(ctx context.Context, request string) (string, error) {
	var action collabAction
	if json.Unmarshal([]byte(request), &action) != nil {
		return "", i18n.New("协作请求无效")
	}
	if action.Action == "list" {
		rows, err := sqlite.ReadRows(ctx, s.db, func(row sqlite.Scanner) (json.RawMessage, error) {
			var body string
			err := row.Scan(&body)
			return json.RawMessage(body), err
		}, `SELECT json_set(snapshot, '$.revision', revision, '$.lease',
			CASE WHEN expires_at > unixepoch() THEN json_object('owner', lease_owner,
			'stage',json_extract(snapshot,'$.stages['||json_extract(snapshot,'$.stageIndex')||'].title'),
			'expiresAt',strftime('%Y-%m-%dT%H:%M:%SZ', expires_at,'unixepoch')) END)
			FROM collab_sessions ORDER BY json_extract(snapshot,'$.updatedAt') DESC`)
		if err != nil {
			return "", err
		}
		data, err := json.Marshal(rows)
		return string(data), err
	}
	if action.ID == "" || action.Revision < 0 {
		return "", i18n.New("协作会话标识无效")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	// Acquire SQLite's writer lock before checking a lease, even on insert.
	if _, err = tx.ExecContext(ctx, "UPDATE collab_sessions SET revision=revision WHERE id=?", action.ID); err != nil {
		return "", err
	}
	var revision, expires int64
	var token, holder, stage string
	err = tx.QueryRowContext(ctx, `SELECT revision, coalesce(lease_token,''), coalesce(lease_owner,''), coalesce(expires_at,0),
		coalesce(json_extract(snapshot,'$.stages['||json_extract(snapshot,'$.stageIndex')||'].title'),'')
		FROM collab_sessions WHERE id=?`, action.ID).Scan(&revision, &token, &holder, &expires, &stage)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	active := expires > time.Now().Unix()
	if active && (token != action.Token || action.Action == "acquire") {
		return "", i18n.Errorf("%s 正在本机执行%s", holder, stage)
	}
	if (action.Action == "save" || action.Action == "acquire") && revision != action.Revision {
		return "", i18n.New("协作版本冲突，请对照最新版本后合并")
	}
	if action.Action != "acquire" && (action.Token != "" || action.Action != "save") && !active {
		return "", i18n.New("协作执行租约已过期")
	}
	switch action.Action {
	case "save":
		err = saveCollab(ctx, tx, action)
	case "acquire":
		if revision == 0 || len(action.Token) < 32 || action.Owner == "" {
			return "", i18n.New("协作执行租约无效")
		}
		_, err = tx.ExecContext(ctx, "UPDATE collab_sessions SET lease_token=?,lease_owner=?,expires_at=unixepoch()+90 WHERE id=?", action.Token, action.Owner, action.ID)
	case "renew":
		_, err = tx.ExecContext(ctx, "UPDATE collab_sessions SET expires_at=unixepoch()+90 WHERE id=?", action.ID)
	case "release":
		_, err = tx.ExecContext(ctx, "UPDATE collab_sessions SET lease_token=NULL,lease_owner=NULL,expires_at=NULL WHERE id=?", action.ID)
	default:
		return "", i18n.New("协作操作无效")
	}
	if err != nil {
		return "", err
	}
	return "{}", tx.Commit()
}

func saveCollab(ctx context.Context, tx *sql.Tx, action collabAction) error {
	var body struct {
		ID, Name                  string
		RequirementID, WorkflowID int64
		Status                    string
		Docs, Messages, Comments  []json.RawMessage
	}
	if json.Unmarshal(action.Snapshot, &body) != nil || body.ID != action.ID || body.Name == "" || body.RequirementID <= 0 ||
		body.Docs == nil || body.Messages == nil || body.Comments == nil {
		return i18n.New("协作会话内容无效")
	}
	old := "{}"
	if action.Revision > 0 {
		if err := tx.QueryRowContext(ctx, "SELECT snapshot FROM collab_sessions WHERE id=? AND requirement_id=?", action.ID, body.RequirementID).Scan(&old); err != nil {
			return err
		}
	}
	if err := checkLocalIntervention(ctx, tx, old, action); err != nil {
		return err
	}
	if body.WorkflowID > 0 && (body.Status == "running" || body.Status == "blocked" || body.Status == "failed") {
		if err := checkActiveSession(ctx, tx, action.ID, body.RequirementID, body.WorkflowID, old); err != nil {
			return err
		}
	}
	if action.Revision == 0 {
		_, err := tx.ExecContext(ctx, "INSERT INTO collab_sessions(id,requirement_id,revision,snapshot) VALUES(?,?,1,?)", action.ID, body.RequirementID, string(action.Snapshot))
		if err != nil {
			return err
		}
		return addCollabEvents(ctx, tx, action, old)
	}
	if err := checkCollabRevision(ctx, tx, old, string(action.Snapshot)); err != nil {
		return err
	}
	for _, key := range []string{"docs", "messages", "comments"} {
		var changed bool
		err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM json_each(?, ?) a WHERE a.value IS NOT json_extract(?, ? || '[' || a.key || ']'))`, old, "$."+key, string(action.Snapshot), "$."+key).Scan(&changed)
		if err != nil {
			return err
		}
		if changed {
			return i18n.New("协作历史不可覆盖")
		}
	}
	_, err := tx.ExecContext(ctx, "UPDATE collab_sessions SET snapshot=?,revision=revision+1 WHERE id=?", string(action.Snapshot), action.ID)
	if err != nil {
		return err
	}
	return addCollabEvents(ctx, tx, action, old)
}

// The caller already owns the SQLite writer lock. Check only new activations
// so legacy duplicates can still be reviewed and completed independently.
func checkActiveSession(ctx context.Context, tx *sql.Tx, id string, requirement, workflow int64, old string) error {
	var duplicate bool
	err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM collab_sessions
		WHERE requirement_id=?1 AND id<>?2 AND json_extract(snapshot,'$.workflowId')=?3
		AND json_extract(snapshot,'$.status') IN ('running','blocked','failed')
		AND NOT coalesce(json_extract(?4,'$.workflowId')=?3 AND json_extract(?4,'$.status') IN ('running','blocked','failed'),0))`,
		requirement, id, workflow, old).Scan(&duplicate)
	if err != nil {
		return err
	}
	if duplicate {
		return i18n.New("[COLLAB_ACTIVE] 此需求和编排已有进行中的协作")
	}
	return nil
}

func addCollabEvents(ctx context.Context, tx *sql.Tx, action collabAction, old string) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO collab_milestones(session_id,revision,type,payload)
	SELECT ?1,?2,kind,payload FROM (
		SELECT 'run.started' kind,json_object('runId',json_extract(?4,'$.runId'),'stage',json_extract(?4,'$.messages[#-1].stageIndex')) payload
		WHERE json_extract(?4,'$.runId') IS NOT NULL AND json_extract(?4,'$.runId') IS NOT json_extract(?3,'$.runId')
		UNION ALL
		SELECT 'gate.unlocked',json_patch(json_extract(?3,'$.gate'),json_object('override',json_extract(?4,'$.override'))) payload
		WHERE json_extract(?3,'$.gate') IS NOT NULL AND json_extract(?3,'$.gate') IS NOT json_extract(?4,'$.gate')
		UNION ALL
		SELECT 'gate.locked',json_extract(?4,'$.gate')
		WHERE json_extract(?4,'$.gate') IS NOT NULL AND json_extract(?3,'$.gate') IS NOT json_extract(?4,'$.gate')
		UNION ALL
		SELECT 'milestone.'||json_extract(value,'$.type'),value FROM json_each(?4,'$.messages')
		WHERE key>=coalesce(json_array_length(?3,'$.messages'),0) AND json_extract(value,'$.type') IN ('question','summary','plan')
		UNION ALL
		SELECT 'intervention.'||json_extract(value,'$.intervention.kind'),value FROM json_each(?4,'$.messages')
		WHERE key>=coalesce(json_array_length(?3,'$.messages'),0) AND json_type(value,'$.intervention')='object'
		UNION ALL
		SELECT 'doc.published',value FROM json_each(?4,'$.docs')
		WHERE key>=coalesce(json_array_length(?3,'$.docs'),0)
		UNION ALL
		SELECT CASE WHEN json_extract(value,'$.type')='summary' THEN 'run.completed'
			WHEN json_extract(value,'$.canceled') THEN 'run.canceled' ELSE 'run.failed' END,
			json_object('runId',json_extract(?4,'$.runId'),'stage',json_extract(value,'$.stageIndex'),'reason',json_extract(value,'$.text'))
		FROM json_each(?4,'$.messages') WHERE key>=coalesce(json_array_length(?3,'$.messages'),0)
		AND json_extract(value,'$.type') IN ('summary','failed')
	)`, action.ID, action.Revision+1, old, string(action.Snapshot))
	return err
}
