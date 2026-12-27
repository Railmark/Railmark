package railmark

import (
	"context"
	"database/sql"

	"railmark/lib/i18n"
)

// Single-user rooms live in browser storage. Only the local creator may
// promote a reply or authorize a file excerpt under the current lease.
func checkLocalIntervention(ctx context.Context, tx *sql.Tx, old string, action collabAction) error {
	var invalid bool
	err := tx.QueryRowContext(ctx, `WITH current AS (
		SELECT json_extract(?1,'$.stageIndex') AS pos, json_extract(?1,'$.gate') AS gate,
			json_extract(?2,'$.messages[#-1]') AS note,
			json_extract(?2,'$.messages[#-1].intervention') AS op
	)
	SELECT coalesce((json_type(?1,'$.workflowSnapshot')='object' AND
		json_extract(?1,'$.stages') IS NOT json_extract(?2,'$.stages')) OR EXISTS (
		SELECT 1 FROM json_each(?2,'$.messages') m
		WHERE m.key>=coalesce(json_array_length(?1,'$.messages'),0) AND json_type(m.value,'$.intervention') IS NOT NULL
		AND NOT coalesce(
			?3<>'' AND json_type(?1,'$.workflowSnapshot')='object' AND coalesce(json_extract(?1,'$.workflowSnapshot.cloud'),0)=0
			AND json_extract(?1,'$.status') IN ('running','blocked','failed') AND json_extract(?1,'$.messages[#-1].type') IS NOT 'plan'
			AND json_extract(?1,'$.stages['||pos||'].slot') NOT IN ('freeze','review','contract')
			AND json_type(gate,'$.approval') IS NULL AND json_type(gate,'$.contract') IS NULL AND json_type(gate,'$.verification') IS NULL
			AND json_remove(?1,'$.revision','$.updatedAt','$.messages')=json_remove(?2,'$.revision','$.updatedAt','$.messages')
			AND json_array_length(?2,'$.messages')=json_array_length(?1,'$.messages')+1
			AND json_extract(note,'$.type')='human' AND json_extract(note,'$.stageIndex')=pos AND trim(json_extract(note,'$.text'))<>''
			AND json_extract(note,'$.actorId')=json_extract(?1,'$.creatorActorId')
			AND json_extract(note,'$.actorId')=coalesce(json_extract(gate,'$.ownerActorId'),json_extract(?1,'$.creatorActorId'))
			AND json_extract(op,'$.revision')=?4
			AND json_extract(op,'$.requirementRevision')=(SELECT revision FROM requirements WHERE id=json_extract(?1,'$.requirementId'))
			AND json_extract(op,'$.seq')>0 AND json_type(op,'$.seq')='integer'
			AND json_extract(op,'$.authorId')=json_extract(note,'$.actorId')
			AND trim(json_extract(op,'$.roomId'))<>'' AND trim(json_extract(note,'$.id'))<>''
			AND NOT EXISTS(SELECT 1 FROM json_each(note) WHERE key NOT IN ('id','stageIndex','actorId','text','type','createdAt','intervention'))
			AND NOT EXISTS(SELECT 1 FROM json_each(?1,'$.messages') prior WHERE json_extract(prior.value,'$.id')=json_extract(note,'$.id'))
			AND (json_extract(op,'$.kind')='adopt' AND NOT EXISTS(SELECT 1 FROM json_each(op)
				WHERE key NOT IN ('kind','revision','requirementRevision','roomId','authorId','seq'))
				AND NOT EXISTS(SELECT 1 FROM json_each(?1,'$.messages') prior WHERE json_extract(prior.value,'$.intervention.roomId')=json_extract(op,'$.roomId'))
			OR json_extract(op,'$.kind') IN ('grant','revoke') AND json_extract(op,'$.targetId')=json_extract(?1,'$.stages['||pos||'].actorId')
				AND json_extract(op,'$.targetId')<>json_extract(note,'$.actorId') AND trim(json_extract(op,'$.name'))<>''
				AND length(json_extract(note,'$.text'))<=8000
				AND NOT EXISTS(SELECT 1 FROM json_each(op) WHERE key NOT IN ('kind','revision','requirementRevision','roomId','authorId','seq','targetId','name'))
				AND (json_extract(op,'$.kind')='revoke')=coalesce((SELECT json_extract(prior.value,'$.intervention.kind')='grant'
					FROM json_each(?1,'$.messages') prior WHERE json_extract(prior.value,'$.stageIndex')=pos
					AND json_extract(prior.value,'$.intervention.roomId')=json_extract(op,'$.roomId')
					ORDER BY prior.key DESC LIMIT 1),0)),0)),0)
	FROM current`, old, string(action.Snapshot), action.Token, action.Revision).Scan(&invalid)
	if err != nil {
		return err
	}
	if invalid {
		return i18n.New("协作会话内容无效")
	}
	return nil
}
