package railmark

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"railmark/lib/i18n"
)

// Keep only source references. The UI resolves names and text from records the
// current member can still open.
type localReviewEvent struct {
	ID            string `json:"id"`
	Kind          string `json:"kind"`
	RequirementID int64  `json:"requirementId"`
	CreatedAt     string `json:"createdAt"`
	SessionID     string `json:"sessionId,omitempty"`
	MessageID     string `json:"messageId,omitempty"`
	Revision      int64  `json:"revision,omitempty"`
	Status        string `json:"status,omitempty"`
	Outcome       string `json:"outcome,omitempty"`
	ActorID       int64  `json:"actorId,omitempty"`
	ReadAt        string `json:"readAt,omitempty"`
}

// The roster is from the registered profile, with planning overrides from the
// selected store. Only legacy teams without an owner use the first enabled human.
const inboxOwner = `WITH humans AS (
  SELECT j.key AS ordinal, j.value->>'id' AS id, j.value->>'userId' AS uid,
    coalesce(json_extract(p.body, '$."'||(j.value->>'id')||'".enabled'), j.value->>'enabled') AS enabled
  FROM json_each(?1,'$.actors') j LEFT JOIN planning_ops p ON p.id='profiles'
  WHERE j.value->>'kind'='human'
)
SELECT coalesce((SELECT id FROM humans WHERE enabled=1 AND
  (uid='local-owner' OR NOT EXISTS(SELECT 1 FROM humans WHERE uid='local-owner'))
  ORDER BY ordinal LIMIT 1),0)`

const appendInboxEvents = `INSERT INTO local_inbox(actor_id,event_id,requirement_id,event,read_at)
 SELECT ?1, e.value->>'id', e.value->>'requirementId', json_remove(e.value,'$.readAt'), e.value->>'readAt'
 FROM json_each(?2) e WHERE CASE WHEN e.value->>'kind'='handoff' THEN EXISTS(
    SELECT 1 FROM planning_events p WHERE p.requirement_id=e.value->>'requirementId'
    AND p.body->>'revision'=e.value->>'revision')
 ELSE EXISTS(
    SELECT 1 FROM collab_sessions s, json_each(s.snapshot,'$.messages') m
    WHERE s.id=e.value->>'sessionId' AND s.requirement_id=e.value->>'requirementId'
    AND m.value->>'id'=e.value->>'messageId') END
 ON CONFLICT(actor_id,event_id) DO UPDATE SET
    event=CASE WHEN local_inbox.event->>'outcome' IS NULL AND excluded.event->>'outcome' IS NOT NULL
        THEN json_set(local_inbox.event,'$.outcome',excluded.event->>'outcome') ELSE local_inbox.event END,
    read_at=coalesce(local_inbox.read_at, excluded.read_at)
 WHERE (local_inbox.event->>'outcome' IS NULL AND excluded.event->>'outcome' IS NOT NULL)
    OR (local_inbox.read_at IS NULL AND excluded.read_at IS NOT NULL)`

func (s *Store) LocalInbox(ctx context.Context, roster string, actorID int64, request string) (string, error) {
	var input struct {
		Events []localReviewEvent
		Seen   []string
	}
	if actorID <= 0 || json.Unmarshal([]byte(request), &input) != nil {
		return "", i18n.New("无效操作")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	var owner int64
	if err := tx.QueryRowContext(ctx, inboxOwner, roster).Scan(&owner); err != nil {
		return "", err
	}
	if actorID != owner {
		return "", i18n.New("当前账号尚未绑定团队成员席位")
	}
	if len(input.Events) > 0 {
		for _, e := range input.Events {
			if (e.Kind != "handoff" && e.Kind != "gate" && e.Kind != "result") || !strings.HasPrefix(e.ID, e.Kind+":") ||
				e.RequirementID <= 0 || e.CreatedAt == "" {
				return "", i18n.New("无效操作")
			}
		}
		rows, err := json.Marshal(input.Events)
		if err != nil {
			return "", err
		}
		if _, err := tx.ExecContext(ctx, appendInboxEvents, actorID, string(rows)); err != nil {
			return "", err
		}
	}
	if len(input.Seen) > 0 {
		ids, err := json.Marshal(input.Seen)
		if err != nil {
			return "", err
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO local_inbox(actor_id,event_id,read_at)
            SELECT ?1,j.value,?3 FROM json_each(?2) j WHERE j.value GLOB 'group:*' OR j.value GLOB 'activity:*'
              OR EXISTS(SELECT 1 FROM local_inbox n WHERE n.actor_id=?1 AND n.event_id=j.value)
            ON CONFLICT(actor_id,event_id) DO UPDATE SET read_at=excluded.read_at WHERE local_inbox.read_at IS NULL`,
			actorID, string(ids), time.Now().UTC().Format(time.RFC3339Nano))
		if err != nil {
			return "", err
		}
	}
	var result string
	err = tx.QueryRowContext(ctx, `SELECT json_object(
        'events',json_group_array(json_patch(event,json_object('readAt',read_at))) FILTER (WHERE event IS NOT NULL),
        'readIds',json_group_array(event_id) FILTER (WHERE read_at IS NOT NULL)
    ) FROM local_inbox WHERE actor_id=?`, actorID).Scan(&result)
	if err != nil {
		return "", err
	}
	return result, tx.Commit()
}
