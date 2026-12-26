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
	var manualEvidence, binding, acceptance string
	var targets int
	err := tx.QueryRowContext(ctx, collabRevisionSQL, old, next).Scan(&invalid, &manualEvidence, &targets, &binding, &acceptance)
	if err != nil {
		return err
	}
	if binding != "" && binding != fmt.Sprintf("%x", sha256.Sum256([]byte(acceptance))) {
		return i18n.New("验收依据已变化，请重新测试")
	}
	if invalid || (manualEvidence != "" && !completeCollabEvidence(manualEvidence, targets)) {
		return i18n.New("协作阶段或文档作者无效")
	}
	return nil
}

const collabRevisionSQL = `WITH current AS (
    SELECT json_extract(?1,'$.stageIndex') AS stage, json_extract(?1,'$.gate') AS gate,
           json_extract(?2,'$.stageIndex') AS new_stage, json_extract(?2,'$.gate') AS new_gate,
           (SELECT key FROM json_each(?2,'$.stages') WHERE json_extract(value,'$.slot')='spec_reviewer' ORDER BY key LIMIT 1) AS red,
           (SELECT value FROM json_each(?2,'$.docs') WHERE json_extract(value,'$.kind')='requirement' ORDER BY key DESC LIMIT 1) AS baseline,
           (SELECT value FROM json_each(?1,'$.docs') WHERE json_extract(value,'$.kind')='report' ORDER BY key DESC LIMIT 1) AS old_report,
           (SELECT value FROM json_each(?2,'$.docs') WHERE json_extract(value,'$.kind')='report' ORDER BY key DESC LIMIT 1) AS report,
           json_extract(?2,'$.messages[#-1]') AS note,
           json_extract(?1,'$.gate.verification') AS verification,
           json_extract(?2,'$.stages['||json_extract(?2,'$.stageIndex')||'].slot') AS slot,
           json_extract(?2,'$.status') AS status
), basis AS (
    SELECT *, (report IS NOT NULL AND coalesce(json_extract(report,'$.retestRequired'),0)=0
            AND json_extract(report,'$.requirementRevision') IS
                (SELECT revision FROM requirements WHERE id=json_extract(?2,'$.requirementId'))
            AND json_extract(report,'$.requirementDocId') IS json_extract(baseline,'$.id')
            AND json_extract(report,'$.planDocId') IS
                (SELECT json_extract(value,'$.id') FROM json_each(?2,'$.docs')
                 WHERE json_extract(value,'$.kind')='plan' ORDER BY key DESC LIMIT 1)) AS current_report
    FROM current
)
SELECT coalesce(new_stage > stage+1 OR (gate IS NOT NULL AND gate IS new_gate AND stage<>new_stage)
    OR (verification IS NOT NULL AND gate IS new_gate AND status IS NOT 'blocked')
    OR (json_type(new_gate,'$.verification') IS NOT NULL AND NOT coalesce(
        json_extract(new_gate,'$.verification') IN ('failed','manual') AND slot='tester'
        AND json_extract(new_gate,'$.kind')='question' AND status='blocked',0))
    OR (verification IS NOT NULL AND gate IS NOT new_gate AND NOT coalesce(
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
              OR (new_stage<stage AND slot IN ('coder','clarifier') AND json_extract(note,'$.returnTo')=new_stage)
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
      THEN coalesce(json_extract(baseline,'$.sourceAcceptanceHash'),'') ELSE '' END,
    coalesce((SELECT acceptance FROM requirements WHERE id=json_extract(?2,'$.requirementId')),'')
FROM basis`
