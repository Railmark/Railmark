package sqlite

// All desktop reopening paths (save, reorder and planning commit) update versions.
// Reconcile only the latest open round. The immutable signed source stays on the event.
const reopenHandoffs = `
CREATE TRIGGER IF NOT EXISTS reopen_version_owner AFTER UPDATE OF state ON versions
WHEN old.state='released' AND new.state='open' AND coalesce(new.owner_id,0)<>0
 AND NOT EXISTS(SELECT 1 FROM local_actors WHERE id=new.owner_id AND body->>'enabled'=1 AND body->>'kind'='human')
BEGIN
 SELECT CASE WHEN new.owner_id IS NOT old.owner_id THEN raise(ABORT,'版本负责人不可用') END;
 UPDATE versions SET owner_id=NULL WHERE id=new.id;
END;
CREATE TRIGGER IF NOT EXISTS reopen_handoffs AFTER UPDATE OF state ON versions
WHEN old.state='released' AND new.state='open'
BEGIN
 INSERT INTO planning_events(requirement_id,body)
 WITH eligible AS (
   SELECT id FROM local_actors WHERE body->>'kind'='human' AND body->>'enabled'=1
 ), current_round AS (
   SELECT r.id,e.body AS b,e.body->>'productActorId' AS prod,e.body->>'engineerId' AS eng
   FROM requirements r JOIN planning_events e ON e.id=(
     SELECT max(id) FROM planning_events WHERE requirement_id=r.id)
   WHERE r.version_id=new.id AND r.state<>'canceled' AND e.body->>'status' IN ('product','confirmed','returned','transfer')
 ), choices AS (
   SELECT c.*,CASE WHEN prod IN eligible THEN prod ELSE json_extract(p.body,'$."'||prod||'".handoffSuccessorId') END AS p1,
     CASE WHEN eng IN eligible THEN eng ELSE json_extract(p.body,'$."'||eng||'".handoffSuccessorId') END AS e1
   FROM current_round c LEFT JOIN planning_ops p ON p.id='profiles'
 ), resolved AS (
   SELECT *,CASE WHEN p1 IN eligible THEN p1 ELSE 0 END AS p2,CASE WHEN e1 IN eligible THEN e1 ELSE 0 END AS e2
   FROM choices
 )
 SELECT id,json_set(b,'$.action','transfer','$.reason','版本重开，原交接成员已失效',
   '$.actorId',0,'$.actorName','本地记录','$.createdAt',strftime('%Y-%m-%dT%H:%M:%fZ','now'),
   '$.productActorId',p2,'$.engineerId',e2,
   '$.resumeStatus',CASE WHEN b->>'status'='transfer' THEN b->>'resumeStatus' WHEN p2=0 OR e2=0 THEN b->>'status' END,
   '$.status',CASE WHEN p2=0 OR e2=0 THEN 'transfer' ELSE b->>'status' END)
 FROM resolved WHERE prod IS NOT p2 OR eng IS NOT e2;

 UPDATE requirements SET product_actor_id=nullif(e.body->>'productActorId',0),
   engineer_id=nullif(e.body->>'engineerId',0),updated_at=e.body->>'createdAt'
 FROM planning_events e WHERE requirements.id=e.requirement_id AND requirements.version_id=new.id
   AND e.id=(SELECT max(id) FROM planning_events WHERE requirement_id=requirements.id)
   AND e.body->>'action'='transfer' AND requirements.state<>'canceled'
   AND (coalesce(product_actor_id,0) IS NOT e.body->>'productActorId' OR coalesce(engineer_id,0) IS NOT e.body->>'engineerId');
END;`
