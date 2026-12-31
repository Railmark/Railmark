-- Exercise the production ledger and its receipt trigger together, including a
-- rollback of the entire command. No observer subscribes during these saves.
reset role;
delete from collab_sessions where requirement_id=1;
set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  token text := gen_random_uuid()::text;
  starter text := '00000000-0000-0000-0000-000000000001';
  reviewer text := '00000000-0000-0000-0000-000000000002';
  s jsonb := '{"id":"inbox","revision":0,"requirementId":1,"name":"审批结果","status":"running","stageIndex":0,
    "stages":[{"title":"确认","slot":"freeze","actorId":1,"id":"freeze","inputs":[]},
      {"title":"方案","slot":"architect","actorId":2,"approverId":5,"id":"plan","inputs":[],"rejectTo":"freeze"}],
    "messages":[],"docs":[],"comments":[],"assets":[],"creatorActorId":1}';
  candidate jsonb;
  mode text;
  inbox jsonb;
  digest text;
begin
  select encode(sha256(convert_to(acceptance,'UTF8')),'hex') into digest from requirements where id=1;
  s := s || jsonb_build_object('workflowId',(select min(id) from team_workflows where team_id=1 and enabled),
    'workflowSnapshot',jsonb_build_object('name','审批结果','version',repeat('a',64),'targetDigest',repeat('b',64),
      'skipped','[]'::jsonb,'skippedIds','[]'::jsonb,'cloud',true,
      'risk','{"level":2,"reasons":[],"multi":false,"policy":{"workflow":"light","parallel":false,"experts":[]}}'::jsonb));
  perform collab_ledger(1,1,'save','inbox',0,s,'');
  perform collab_ledger(1,1,'acquire','inbox',1,null,token);
  s := s || '{"revision":1,"status":"blocked","gate":{"id":"freeze","kind":"question","ownerActorId":1,"reason":"确认"}}';
  s := jsonb_set(s,'{messages}',jsonb_build_array(
    '{"id":"freeze","stageIndex":0,"actorId":1,"type":"question","text":"确认"}'::jsonb||jsonb_build_object('sourceAcceptanceHash',digest)));
  perform collab_ledger(1,1,'save','inbox',1,s,token);
  s := jsonb_set((s-'gate')||'{"revision":2,"status":"running","stageIndex":1}','{messages}',s->'messages'||
    '{"id":"start","stageIndex":0,"actorId":1,"type":"human","text":"通过"}');
  perform collab_ledger(1,1,'save','inbox',2,s,token);
  s := jsonb_set(s||'{"revision":3,"status":"blocked","gate":{"id":"approval","kind":"question","ownerActorId":5,"reason":"审批","approval":true}}',
    '{messages}',s->'messages'||'[{"id":"draft","stageIndex":1,"actorId":2,"type":"summary","text":"方案","unverifiedItems":[]},
      {"id":"approval","stageIndex":1,"actorId":2,"type":"question","text":"审批"}]');
  perform collab_ledger(1,1,'save','inbox',3,s,token);
  perform collab_ledger(1,1,'release','inbox',0,null,token);
  perform set_config('request.jwt.claim.sub',reviewer,true);
  perform collab_ledger(1,5,'acquire','inbox',4,null,token);
  foreach mode in array array['approved','rejected','superseded'] loop
    begin
      if mode='approved' then
        candidate:=jsonb_set((s-'gate')||'{"revision":4,"status":"completed"}','{messages}',s->'messages'||
          '{"id":"decision","type":"human","actorId":5,"stageIndex":1,"text":"好","approvedNodeId":"plan"}');
      else
        candidate:=jsonb_set((s-'gate')||'{"revision":4,"status":"running","stageIndex":0}','{messages}',s->'messages'||
          '{"id":"decision","type":"human","actorId":5,"stageIndex":1,"text":"补齐缺失信息","returnTo":0}');
        if mode='superseded' then
          execute 'reset role';
          update requirements set acceptance='新版' where id=1;
          execute 'set role authenticated';
          candidate:=jsonb_set(candidate,'{messages,-1,text}','"原验收标准已变化，请重新确认需求。"');
        end if;
      end if;
      perform collab_ledger(1,5,'save','inbox',4,candidate,token);
      inbox:=personal_inbox(1,auth.uid());
      if not (inbox->'events' @> jsonb_build_array(jsonb_build_object('id','gate:inbox:approval:approval','outcome',mode)))
         or inbox->'events' @> '[{"id":"result:inbox:decision"}]'
        then raise exception 'invalid approval outcome %',mode; end if;
      perform set_config('request.jwt.claim.sub',starter,true);
      inbox:=personal_inbox(1,auth.uid());
      if mode='superseded' then
        if inbox->'events' @> '[{"id":"result:inbox:decision"}]'
          then raise exception 'source refresh treated as rejection'; end if;
      elsif not inbox->'events' @> jsonb_build_array(jsonb_build_object('id','result:inbox:decision','status',mode,'actorId',5))
        then raise exception 'Bot requester missing %',mode; end if;
      raise exception using errcode='P9001',message='rollback this transition';
    exception when sqlstate 'P9001' then null;
    end;
    if personal_inbox(1,auth.uid())->'readIds' ? 'gate:inbox:approval:approval'
      then raise exception 'rollback incorrectly read the gate'; end if;
    perform set_config('request.jwt.claim.sub',starter,true);
    if personal_inbox(1,auth.uid())->'events' @> '[{"id":"result:inbox:decision"}]'
      then raise exception 'rollback retained approval result'; end if;
    perform set_config('request.jwt.claim.sub',reviewer,true);
  end loop;
end$$;
