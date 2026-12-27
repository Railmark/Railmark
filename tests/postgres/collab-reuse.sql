begin;
reset role;
delete from collab_sessions where requirement_id=1;
set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  token text := gen_random_uuid()::text;
  s jsonb := '{"id":"reuse","revision":0,"requirementId":1,"name":"并行","status":"running","stageIndex":0,
    "stages":[{"title":"确认","slot":"freeze","actorId":1,"id":"freeze","inputs":[]},
      {"title":"左","slot":"custom","actorId":2,"id":"left","inputs":[]},
      {"title":"右","slot":"custom","actorId":3,"approverId":1,"id":"right","inputs":[]},
      {"title":"复核","slot":"custom","actorId":4,"id":"join","inputs":["left","right"],"rejectTo":"left"}],
    "messages":[],"docs":[],"comments":[],"assets":[],"creatorActorId":1}';
  candidate jsonb;
  digest text;
begin
  select encode(sha256(convert_to(acceptance,'UTF8')),'hex') into digest from requirements where id=1;
  s := s || jsonb_build_object('workflowId',(select min(id) from team_workflows where team_id=1 and enabled),
    'workflowSnapshot',jsonb_build_object('name','分支','version',repeat('a',64),'targetDigest',repeat('b',64),
      'skipped','["附加"]'::jsonb,'skippedIds','["extra"]'::jsonb,'skipReasons','{"extra":"仅 L4 · L2"}'::jsonb,
      'triggerState','todo','onPassStates','{"left":"testing"}'::jsonb,'cloud',true,
      'risk','{"level":2,"reasons":[],"multi":false,"policy":{"workflow":"light","parallel":false,"experts":[]}}'::jsonb));
  perform collab_ledger(1,1,'save','reuse',0,s,'');
  perform collab_ledger(1,1,'acquire','reuse',1,null,token);
  s := s || '{"revision":1,"status":"blocked","gate":{"id":"freeze","kind":"question","ownerActorId":1,"reason":"确认"}}';
  s := jsonb_set(s,'{messages}',jsonb_build_array(
    '{"id":"freeze","stageIndex":0,"actorId":1,"type":"question","text":"确认"}'::jsonb||jsonb_build_object('sourceAcceptanceHash',digest)));
  perform collab_ledger(1,1,'save','reuse',1,s,token);
  s := jsonb_set((s-'gate')||'{"revision":2,"status":"running","stageIndex":1}','{messages}',s->'messages'||
    '{"id":"start","stageIndex":0,"actorId":1,"type":"human","text":"通过"}');
  perform collab_ledger(1,1,'save','reuse',2,s,token);
  s := jsonb_set(s||'{"revision":3,"stageIndex":2}','{messages}',s->'messages'||
    '{"id":"left","stageIndex":1,"actorId":2,"type":"summary","text":"左","unverifiedItems":[]}');
  perform collab_ledger(1,1,'save','reuse',3,s,token);
  begin
    perform collab_ledger(1,1,'save','reuse',4,s||'{"revision":4,"stageIndex":3}',token);
    raise exception 'advance without approval';
  exception when others then if sqlerrm not like '[INVALID_%' then raise; end if; end;
  s := jsonb_set(s||'{"revision":4,"status":"blocked","gate":{"id":"approval","kind":"question","ownerActorId":1,"reason":"审批","approval":true}}',
    '{messages}',s->'messages'||'[{"id":"right","stageIndex":2,"actorId":3,"type":"summary","text":"右","unverifiedItems":[]},
      {"id":"approval","stageIndex":2,"actorId":3,"type":"question","text":"审批"}]');
  perform collab_ledger(1,1,'save','reuse',4,s,token);
  s := jsonb_set((s-'gate')||'{"revision":5,"status":"running","stageIndex":3}','{messages}',s->'messages'||
    '{"id":"pass","stageIndex":2,"actorId":1,"type":"human","text":"通过","approvedNodeId":"right"}');
  perform collab_ledger(1,1,'save','reuse',5,s,token);
  s := jsonb_set(s||'{"revision":6,"stageIndex":1}','{messages}',s->'messages'||
    '{"id":"return","stageIndex":3,"actorId":1,"type":"human","text":"修改左侧","returnTo":1}');
  perform collab_ledger(1,1,'save','reuse',6,s,token);
  s := jsonb_set(s||'{"revision":7,"stageIndex":2}','{messages}',s->'messages'||
    '{"id":"left2","stageIndex":1,"actorId":2,"type":"summary","text":"新版","unverifiedItems":[]}');
  perform collab_ledger(1,1,'save','reuse',7,s,token);
  candidate := s||'{"revision":8,"stageIndex":3}';
  perform collab_ledger(1,1,'save','reuse',8,candidate,token);
  execute 'reset role';
  if private.collab_reuse(1,jsonb_set(s,'{stages,2,inputs}','["left"]'),
      jsonb_set(candidate,'{stages,2,inputs}','["left"]'),true) then raise exception 'dependency ignored'; end if;
  if private.collab_reuse(1,s,candidate,false) then raise exception 'lease ignored'; end if;
  s := candidate||'{"status":"completed"}';
  update requirements set acceptance='新版' where id=1;
  perform private.collab_transition(1,1,s,s||'{"name":"新群名"}',false);
  begin
    perform private.collab_transition(1,1,candidate,s,true);
    raise exception 'stale freeze accepted';
  exception when others then if sqlerrm not like '[STALE_REPORT]%' then raise; end if; end;
end$$;
rollback;
