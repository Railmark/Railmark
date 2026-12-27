package railmark

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"fmt"

	"railmark/lib/i18n"
)

func checkCollabRevision(ctx context.Context, tx *sql.Tx, old, next string) error {
	var invalid bool
	var manualEvidence, binding, acceptance, frozen string
	var targets int
	err := tx.QueryRowContext(ctx, collabRevisionSQL, old, next).Scan(&invalid, &manualEvidence, &targets, &binding, &acceptance, &frozen)
	if err != nil {
		return err
	}
	hash := fmt.Sprintf("%x", sha256.Sum256([]byte(acceptance)))
	if binding != "" && binding != hash {
		return i18n.New("验收依据已变化，请重新测试")
	}
	if frozen != "" && frozen == hash {
		return i18n.New("验收依据未变化，请按编排退回")
	}
	if invalid || (manualEvidence != "" && !completeCollabEvidence(manualEvidence, targets)) {
		return i18n.New("协作阶段或文档作者无效")
	}
	return nil
}

const collabRevisionSQL = `WITH RECURSIVE current AS (
    SELECT json_extract(?1,'$.stageIndex') AS stage, json_extract(?1,'$.gate') AS gate,
           json_extract(?2,'$.stageIndex') AS new_stage, json_extract(?2,'$.gate') AS new_gate,
           (SELECT key FROM json_each(?2,'$.stages') WHERE json_extract(value,'$.slot')='spec_reviewer' ORDER BY key LIMIT 1) AS red,
           (SELECT value FROM json_each(?2,'$.docs') WHERE json_extract(value,'$.kind')='requirement' ORDER BY key DESC LIMIT 1) AS baseline,
           (SELECT value FROM json_each(?1,'$.docs') WHERE json_extract(value,'$.kind')='report' ORDER BY key DESC LIMIT 1) AS old_report,
           (SELECT value FROM json_each(?2,'$.docs') WHERE json_extract(value,'$.kind')='report' ORDER BY key DESC LIMIT 1) AS report,
           json_extract(?2,'$.messages[#-1]') AS note,
           json_extract(?2,'$.stages['||json_extract(?1,'$.stageIndex')||']') AS node,
           json_extract(?1,'$.gate.verification') AS verification,
           json_extract(?2,'$.stages['||json_extract(?2,'$.stageIndex')||'].slot') AS slot,
           json_extract(?2,'$.status') AS status,
           (SELECT json_extract(value,'$.sourceAcceptanceHash') FROM json_each(?1,'$.messages')
              WHERE json_type(value,'$.sourceAcceptanceHash')='text' ORDER BY key DESC LIMIT 1) AS frozen_hash
), ancestors AS (
    SELECT stage AS pos, node FROM current
    UNION SELECT s.key, s.value FROM ancestors a, json_each(a.node,'$.inputs') i, json_each(?1,'$.stages') s
      WHERE json_extract(s.value,'$.id')=i.value
), history AS (
    SELECT m.key, m.value, row_number() OVER (ORDER BY m.key DESC) AS n
    FROM current, json_each(?1,'$.messages') m
    WHERE json_extract(m.value,'$.stageIndex')=stage AND json_type(m.value,'$.consultationId') IS NULL
      AND json_type(m.value,'$.commentIndex') IS NULL AND json_type(m.value,'$.reviewAction') IS NULL
), sources AS (
    SELECT i.key AS pos, json_extract(m.value,'$.id') AS id, m.key AS sequence,
           row_number() OVER (PARTITION BY i.key ORDER BY json_extract(m.value,'$.type')='summary' DESC,m.key DESC) AS rank
    FROM current, json_each(node,'$.inputs') i, json_each(?1,'$.stages') s, json_each(?1,'$.messages') m
    WHERE s.key<stage AND json_extract(s.value,'$.id')=i.value
      AND json_extract(m.value,'$.stageIndex')=s.key AND json_extract(m.value,'$.actorId')=json_extract(s.value,'$.actorId')
      AND json_extract(m.value,'$.type') IN ('summary','human') AND trim(json_extract(m.value,'$.text'))<>''
      AND json_type(m.value,'$.returnTo') IS NULL AND json_type(m.value,'$.transferTo') IS NULL
      AND json_type(m.value,'$.consultationId') IS NULL AND json_type(m.value,'$.commentIndex') IS NULL
      AND json_type(m.value,'$.reviewAction') IS NULL AND json_type(m.value,'$.intervention') IS NULL
      AND (json_type(s.value,'$.approverId') IS NULL OR EXISTS (
        SELECT 1 FROM json_each(?1,'$.messages') a WHERE a.key>m.key
          AND json_extract(a.value,'$.type')='human' AND json_extract(a.value,'$.stageIndex')=s.key
          AND json_extract(a.value,'$.approvedNodeId')=i.value
          AND json_extract(a.value,'$.actorId')=json_extract(s.value,'$.approverId')))
), reuse AS (
    SELECT 1 FROM current JOIN history output ON output.n=CASE WHEN json_extract(node,'$.approverId') IS NULL THEN 1 ELSE 3 END
    WHERE json_type(?1,'$.workflowSnapshot')='object' AND gate IS NULL AND new_gate IS NULL
      AND json_extract(?1,'$.status')='running' AND status='running' AND new_stage=stage+1
      AND json_extract(node,'$.slot') IN ('custom','sre','sql_review')
      AND json_type(node,'$.id')='text' AND json_type(node,'$.inputs')='array'
      AND json_remove(?1,'$.stageIndex','$.revision','$.updatedAt')=json_remove(?2,'$.stageIndex','$.revision','$.updatedAt')
      AND json_extract(output.value,'$.actorId')=json_extract(node,'$.actorId')
      AND trim(json_extract(output.value,'$.text'))<>''
      AND json_type(output.value,'$.docId') IS NULL AND json_type(output.value,'$.returnTo') IS NULL
      AND (json_type(node,'$.nodePolicy') IS NULL OR json_type(output.value,'$.nodeOutput')='object')
      AND (SELECT count(*) FROM sources WHERE rank=1 AND sequence<output.key AND id IS NOT NULL)=json_array_length(node,'$.inputs')
      AND (json_type(output.value,'$.nodeOutput') IS NULL OR json_extract(output.value,'$.nodeOutput.inputs')=
        (SELECT json_group_array(id) FROM (SELECT id FROM sources WHERE rank=1 ORDER BY pos)))
      AND (json_type(output.value,'$.inputRevision') IS NULL OR json_extract(output.value,'$.inputRevision')=
        (SELECT revision FROM requirements WHERE id=json_extract(?1,'$.requirementId')))
      AND (json_extract(output.value,'$.type')='summary' OR
        (json_extract(output.value,'$.type')='human' AND json_type(output.value,'$.transferTo') IS NULL
          AND EXISTS (SELECT 1 FROM history q WHERE q.n=output.n+1 AND json_extract(q.value,'$.type')='question')))
      AND (output.n=1 OR EXISTS (SELECT 1 FROM history decision JOIN history q ON q.n=2
        WHERE decision.n=1 AND json_extract(q.value,'$.type')='question'
          AND json_extract(decision.value,'$.type')='human'
          AND json_extract(decision.value,'$.approvedNodeId')=json_extract(node,'$.id')
          AND json_extract(decision.value,'$.actorId')=json_extract(node,'$.approverId')))
      AND EXISTS (SELECT 1 FROM json_each(?1,'$.messages') m WHERE m.key>output.key
        AND json_extract(m.value,'$.returnTo')<stage AND json_extract(m.value,'$.stageIndex')>stage)
      AND NOT EXISTS (SELECT 1 FROM json_each(?1,'$.messages') m WHERE m.key>output.key
        AND json_extract(m.value,'$.returnTo') IS NOT NULL
        AND (EXISTS (SELECT 1 FROM ancestors a WHERE a.pos IN (json_extract(m.value,'$.returnTo'),json_extract(m.value,'$.stageIndex')))
          OR (json_extract(m.value,'$.returnTo')<=stage AND json_extract(?1,'$.stages['||json_extract(m.value,'$.returnTo')||'].slot') IN ('freeze','clarifier'))))
), basis AS (
    SELECT *, (frozen_hash IS NOT NULL AND slot='freeze' AND new_gate IS NULL AND status='running'
            AND json_array_length(?2,'$.messages')=json_array_length(?1,'$.messages')+1
            AND json_extract(note,'$.type')='human' AND json_extract(note,'$.returnTo')=new_stage
            AND json_extract(note,'$.stageIndex')=stage AND json_extract(note,'$.text') LIKE '原验收标准已变化，请重新确认需求。%'
            AND (gate IS NULL OR json_extract(note,'$.actorId')=json_extract(gate,'$.ownerActorId'))) AS reconfirm,
           (report IS NOT NULL AND coalesce(json_extract(report,'$.retestRequired'),0)=0
            AND json_extract(report,'$.requirementRevision') IS
                (SELECT revision FROM requirements WHERE id=json_extract(?2,'$.requirementId'))
            AND json_extract(report,'$.requirementDocId') IS json_extract(baseline,'$.id')
            AND json_extract(report,'$.planDocId') IS
                (SELECT json_extract(value,'$.id') FROM json_each(?2,'$.docs')
                 WHERE json_extract(value,'$.kind')='plan' ORDER BY key DESC LIMIT 1)) AS current_report
    FROM current
)
SELECT coalesce(new_stage > stage+1 OR (gate IS NOT NULL AND gate IS new_gate AND stage<>new_stage)
    OR (json_type(?1,'$.workflowSnapshot')='object' AND new_stage>stage
        AND json_extract(?1,'$.messages')=json_extract(?2,'$.messages') AND NOT EXISTS (SELECT 1 FROM reuse))
    OR json_extract(?1,'$.creatorActorId') IS NOT json_extract(?2,'$.creatorActorId')
    OR json_extract(?1,'$.workflowSnapshot') IS NOT json_extract(?2,'$.workflowSnapshot')
    OR EXISTS (
        SELECT 1 FROM json_each(?2,'$.messages') m
        WHERE m.key>=json_array_length(?1,'$.messages') AND json_extract(m.value,'$.type')='human'
          AND json_type(m.value,'$.inputRevision') IS NOT NULL AND NOT coalesce(
            json_type(?1,'$.workflowSnapshot')='object' AND json_extract(node,'$.slot') IN ('custom','sre','sql_review')
            AND json_extract(gate,'$.kind')='question' AND json_type(gate,'$.approval') IS NULL
            AND json_type(gate,'$.contract') IS NULL AND json_type(gate,'$.verification') IS NULL
            AND json_extract(m.value,'$.actorId')=json_extract(gate,'$.ownerActorId')
            AND json_extract(m.value,'$.actorId')=json_extract(node,'$.actorId')
            AND json_extract(m.value,'$.stageIndex')=stage
            AND json_type(m.value,'$.inputRevision')='integer' AND json_extract(m.value,'$.inputRevision')=
                (SELECT revision FROM requirements WHERE id=json_extract(?2,'$.requirementId'))
            AND trim(json_extract(m.value,'$.text'))<>''
            AND NOT EXISTS (SELECT 1 FROM json_each(m.value) field
              WHERE field.key NOT IN ('id','actorId','stageIndex','type','text','createdAt','inputRevision'))
            AND ((m.key=json_array_length(?2,'$.messages')-1 AND new_gate IS NULL AND
              (new_stage=stage+1 AND status='running' OR new_stage=stage AND status='completed' AND stage=json_array_length(?2,'$.stages')-1))
              OR (m.key=json_array_length(?2,'$.messages')-2 AND json_extract(new_gate,'$.approval')=1
                AND json_extract(note,'$.stageIndex')=stage AND json_extract(note,'$.actorId')=json_extract(node,'$.actorId'))),0))
    OR (json_extract(new_gate,'$.approval')=1 AND gate IS NOT new_gate AND NOT coalesce(
        status='blocked' AND stage=new_stage AND json_extract(new_gate,'$.kind')='question'
        AND json_extract(new_gate,'$.ownerActorId')=json_extract(node,'$.approverId')
        AND json_extract(note,'$.id')=json_extract(new_gate,'$.id')
        AND json_extract(note,'$.actorId')=json_extract(node,'$.actorId')
        AND json_extract(note,'$.type')='question',0))
    OR (json_extract(node,'$.approverId') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM reuse) AND (new_stage>stage OR
        (status='completed' AND json_extract(?1,'$.status') IS NOT 'completed'))
        AND NOT coalesce(json_extract(gate,'$.approval')=1 AND new_gate IS NULL
            AND json_extract(note,'$.type')='human' AND json_extract(note,'$.stageIndex')=stage
            AND json_extract(note,'$.actorId')=json_extract(node,'$.approverId')
            AND json_extract(note,'$.approvedNodeId')=json_extract(node,'$.id'),0))
    OR (json_extract(gate,'$.approval')=1 AND gate IS NOT new_gate AND new_stage<=stage AND status<>'completed' AND NOT coalesce(reconfirm,0)
        AND NOT coalesce(new_gate IS NULL AND status='running' AND new_stage<stage
            AND json_extract(note,'$.returnTo')=new_stage AND json_extract(note,'$.type')='human'
            AND json_extract(note,'$.actorId')=json_extract(gate,'$.ownerActorId')
            AND json_extract(node,'$.rejectTo')=json_extract(?2,'$.stages['||new_stage||'].id'),0))
    OR (verification IS NOT NULL AND gate IS new_gate AND status IS NOT 'blocked')
    OR (json_type(new_gate,'$.verification') IS NOT NULL AND NOT coalesce(
        json_extract(new_gate,'$.verification') IN ('failed','manual') AND slot='tester'
        AND json_extract(new_gate,'$.kind')='question' AND status='blocked',0))
    OR (verification IS NOT NULL AND gate IS NOT new_gate AND NOT coalesce(reconfirm,0) AND NOT coalesce(
        new_gate IS NULL AND status='running' AND json_extract(note,'$.type')='human'
        AND json_extract(note,'$.actorId')=json_extract(gate,'$.ownerActorId')
        AND json_extract(note,'$.stageIndex')=stage
        AND ((new_stage=red AND json_extract(note,'$.returnTo')=red
              AND json_extract(?2,'$.messages[#-2].commentIndex') IS NOT NULL
              AND json_extract(?2,'$.messages[#-2].docId')=json_extract(baseline,'$.id')
              AND json_array_length(?2,'$.docs')=json_array_length(?1,'$.docs')+1)
          OR (json_extract(?2,'$.docs') IS json_extract(?1,'$.docs')
            AND json_array_length(?2,'$.messages')=json_array_length(?1,'$.messages')+1
            AND json_type(note,'$.text')='text' AND trim(json_extract(note,'$.text'),char(9,10,11,12,13,32))<>''
            AND ((new_stage=stage AND json_type(note,'$.returnTo') IS NULL)
              OR (new_stage<stage AND (slot IN ('coder','clarifier') OR
                  json_extract(node,'$.rejectTo')=json_extract(?2,'$.stages['||new_stage||'].id'))
                  AND json_extract(note,'$.returnTo')=new_stage)
              OR (new_stage=stage+1 AND verification='manual' AND current_report
                  AND EXISTS (SELECT 1 FROM json_each(?2,'$.stages') s
                    WHERE s.key>stage AND json_extract(s.value,'$.slot')='review')
                  AND json_type(note,'$.returnTo') IS NULL)))),0))
    OR (verification IS NULL AND json_extract(?1,'$.stages['||stage||'].slot')='tester'
        AND (new_stage>stage OR status='completed')
        AND EXISTS (SELECT 1 FROM json_each(?1,'$.messages') m
            WHERE json_extract(m.value,'$.type')='failed' AND json_extract(m.value,'$.docId')=json_extract(old_report,'$.id'))
        AND NOT EXISTS (SELECT 1 FROM json_each(?2,'$.messages') m
            WHERE m.key>=json_array_length(?1,'$.messages') AND json_extract(m.value,'$.type')='summary'
            AND json_extract(m.value,'$.actorId')=json_extract(?1,'$.stages['||stage||'].actorId')
            AND json_extract(report,'$.actorId')=json_extract(?1,'$.stages['||stage||'].actorId')
            AND json_extract(m.value,'$.stageIndex')=stage AND json_type(m.value,'$.commentIndex') IS NULL
            AND json_extract(m.value,'$.docId')=json_extract(report,'$.id')
            AND json_extract(report,'$.id')<>json_extract(old_report,'$.id') AND current_report))
    OR (new_stage>red AND json_extract(baseline,'$.version')>1
        AND (new_stage>stage OR json_extract(?2,'$.status')='completed' OR json_extract(?2,'$.docs') IS NOT json_extract(?1,'$.docs'))
        AND NOT EXISTS (SELECT 1 FROM json_each(?2,'$.messages')
          WHERE json_extract(value,'$.stageIndex')=red AND json_extract(value,'$.reviewedDocId')=json_extract(baseline,'$.id')))
    OR (json_extract(?2,'$.status')='completed' AND json_extract(?1,'$.status') IS NOT 'completed'
        AND EXISTS (SELECT 1 FROM json_each(?2,'$.stages') WHERE json_extract(value,'$.slot')='tester')
        AND NOT current_report)
    OR json_extract(?1,'$.stages') IS NOT json_extract(?2,'$.stages')
    OR EXISTS (
        SELECT 1 FROM json_each(?2,'$.docs') d
        WHERE d.key >= json_array_length(?1,'$.docs') AND (
            json_extract(d.value,'$.actorId') IS NULL
            OR (json_extract(d.value,'$.actorId') IS NOT json_extract(?1,'$.stages['||stage||'].actorId') AND (
                ((stage<>new_stage OR gate IS NOT new_gate) AND NOT coalesce((
                    new_stage=red AND new_stage<=stage AND new_gate IS NULL AND json_extract(?2,'$.status')='running'
                    AND json_extract(d.value,'$.kind')='requirement'
                    AND json_array_length(?2,'$.docs')=json_array_length(?1,'$.docs')+1
                    AND json_extract(?2,'$.messages[#-2].commentIndex') IS NOT NULL
                    AND json_extract(?2,'$.messages[#-2].docId')=json_extract(d.value,'$.id')
                    AND json_extract(?2,'$.messages[#-1].type')='human'
                    AND json_extract(?2,'$.messages[#-1].returnTo')=red
                    AND (gate IS NULL OR json_extract(?2,'$.messages[#-1].actorId')=json_extract(gate,'$.ownerActorId'))
                ),0))
                OR NOT EXISTS (SELECT 1 FROM json_each(?1,'$.docs') prior
                    WHERE json_extract(prior.value,'$.kind')=json_extract(d.value,'$.kind'))
                OR NOT EXISTS (SELECT 1 FROM json_each(?2,'$.messages') m
                    WHERE m.key >= json_array_length(?1,'$.messages')
                    AND json_extract(m.value,'$.type')='summary'
                    AND json_extract(m.value,'$.docId')=json_extract(d.value,'$.id')
                    AND json_extract(m.value,'$.actorId')=json_extract(d.value,'$.actorId')
                    AND json_extract(m.value,'$.stageIndex')<stage
                    AND json_extract(m.value,'$.actorId')=json_extract(?1,'$.stages['||json_extract(m.value,'$.stageIndex')||'].actorId'))
            ))
        )
    ), 0),
    CASE WHEN verification='manual' AND new_stage>stage THEN coalesce(json_extract(note,'$.text'),'') ELSE '' END,
    (SELECT count(*) FROM deliveries WHERE requirement_id=json_extract(?2,'$.requirementId')),
    CASE WHEN (status='completed' AND json_extract(?1,'$.status') IS NOT 'completed')
          OR (verification IS NOT NULL AND new_stage>stage)
          OR (new_stage>stage AND json_extract(?1,'$.stages['||stage||'].slot')='tester')
      THEN coalesce(json_extract(baseline,'$.sourceAcceptanceHash'),frozen_hash,'')
      WHEN new_stage>stage THEN coalesce(frozen_hash,'')
      WHEN json_type(note,'$.sourceAcceptanceHash')='text' THEN json_extract(note,'$.sourceAcceptanceHash')
      ELSE '' END,
    coalesce((SELECT acceptance FROM requirements WHERE id=json_extract(?2,'$.requirementId')),''),
    CASE WHEN reconfirm THEN frozen_hash ELSE '' END
FROM basis`
