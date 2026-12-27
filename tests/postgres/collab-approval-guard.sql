set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  token text := gen_random_uuid()::text;
  s jsonb := '{"id":"approval_guard","revision":0,"requirementId":2,"name":"方案审批","status":"running","stageIndex":0,
    "stages":[{"title":"方案","slot":"architect","actorId":2,"approverId":1,"id":"plan","inputs":[]},
      {"title":"检查","slot":"custom","actorId":3,"id":"next","inputs":["plan"],"rejectTo":"plan"}],
    "messages":[],"docs":[],"comments":[],"assets":[],"creatorActorId":1}';
  draft jsonb := '{"id":"draft","type":"summary","actorId":2,"stageIndex":0,"text":"方案","docId":"v1","unverifiedItems":[]}';
  review jsonb := '{"id":"gate","type":"question","actorId":2,"stageIndex":0,"text":"请审批"}';
  revision jsonb := '{"id":"edit","type":"summary","actorId":2,"stageIndex":0,"text":"修订","docId":"v2","commentIndex":1,"unverifiedItems":[]}';
  candidate jsonb;
begin
  s := s || jsonb_build_object('workflowId',(select min(id) from team_workflows where team_id=1 and enabled),
    'workflowSnapshot',jsonb_build_object('name','方案审批','version',repeat('a',64),'targetDigest',repeat('b',64),
      'skipped','[]'::jsonb,'skippedIds','[]'::jsonb,'cloud',true,
      'risk','{"level":2,"reasons":[],"multi":false,"policy":{"workflow":"light","parallel":false,"experts":[]}}'::jsonb));
  candidate := jsonb_set(s,'{stages}','[{"title":"方案","slot":"architect","actorId":5,"approverId":1,"id":"plan","inputs":[]},
      {"title":"研发","slot":"coder","actorId":3,"id":"code","inputs":["plan"]},
      {"title":"测试","slot":"tester","actorId":4,"id":"test","inputs":["code"]}]');
  begin
    perform collab_ledger(1,1,'save','approval_guard',0,candidate,'');
    raise exception 'human approval accepted in delivery';
  exception when others then if sqlerrm not like '[INVALID_APPROVAL] 交付流程%' then raise; end if; end;
  perform collab_ledger(1,1,'save','approval_guard',0,s,'');
  perform collab_ledger(1,1,'acquire','approval_guard',1,null,token);
  s := s || '{"revision":1,"status":"blocked","gate":{"id":"gate","kind":"question","ownerActorId":1,"reason":"请审批","approval":true},
    "docs":[{"id":"v1","actorId":2,"kind":"plan","version":1,"markdown":"旧版"}]}';
  s := jsonb_set(s,'{messages}',jsonb_build_array(draft,review));
  perform collab_ledger(1,1,'save','approval_guard',1,s,token);
  s := (s-'gate') || '{"revision":2,"status":"running","stageIndex":1}';
  s := jsonb_set(s,'{messages}',s->'messages'||'{"id":"accept","type":"human","actorId":1,"stageIndex":0,"text":"通过","approvedNodeId":"plan"}');
  perform collab_ledger(1,1,'save','approval_guard',2,s,token);
  s := s || '{"revision":3,"comments":[{"actorId":1,"docId":"v1","anchor":"1","text":"记录意见"}]}';
  perform collab_ledger(1,1,'save','approval_guard',3,s,token);
  s := s || '{"revision":4}';
  candidate := jsonb_set(s,'{comments}',s->'comments'||'{"actorId":1,"docId":"v1","anchor":"1","text":"@主持 修改"}');
  begin
    perform collab_ledger(1,1,'save','approval_guard',4,jsonb_set(candidate,'{messages}',s->'messages'||
      '{"id":"start","type":"plan","actorId":2,"stageIndex":0,"text":"开始修订","commentIndex":1}'),token);
    raise exception 'approved document edit started';
  exception when others then if sqlerrm not like '[INVALID_APPROVAL] 文档已通过审批%' then raise; end if; end;
  candidate := jsonb_set(candidate,'{docs}',s->'docs'||'{"id":"v2","actorId":2,"kind":"plan","version":2,"markdown":"新版"}');
  foreach revision in array array[revision,revision-'commentIndex'] loop
    begin
      perform collab_ledger(1,1,'save','approval_guard',4,jsonb_set(candidate,'{messages}',s->'messages'||revision),token);
      raise exception 'approved document modified';
    exception when others then if sqlerrm not like '[INVALID_APPROVAL] 文档已通过审批%' then raise; end if; end;
  end loop;
  s := jsonb_set(s||'{"stageIndex":0}','{messages}',s->'messages'||
    '{"id":"back","type":"human","actorId":1,"stageIndex":1,"text":"退回","returnTo":0}');
  perform collab_ledger(1,1,'save','approval_guard',4,s,token);
  candidate := jsonb_set(candidate||'{"revision":5,"stageIndex":0}','{messages}',s->'messages'||(revision||'{"commentIndex":1}'));
  perform collab_ledger(1,1,'save','approval_guard',5,candidate,token);
  perform collab_ledger(1,1,'release','approval_guard',0,null,token);
end$$;
