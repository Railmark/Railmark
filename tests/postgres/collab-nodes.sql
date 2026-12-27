set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  token text := gen_random_uuid()::text;
  owner_id text := '00000000-0000-0000-0000-000000000001';
  guest_id text := '00000000-0000-0000-0000-000000000002';
  s jsonb := '{"id":"nodes","revision":0,"requirementId":2,"name":"自定义流程","status":"running","stageIndex":0,
    "stages":[{"title":"草案","slot":"custom","actorId":2,"id":"draft","inputs":[],
      "nodePolicy":{"questions":true,"review":false,"outputName":"范围","requirements":"限制次数"}},
      {"title":"校对","slot":"custom","actorId":3,"id":"editor","inputs":["draft"],
      "nodePolicy":{"questions":false,"review":true,"outputName":"","requirements":""}},
      {"title":"确认","slot":"custom","actorId":1,"id":"confirm","inputs":["editor"]}],
    "messages":[],"docs":[],"comments":[],"assets":[],"creatorActorId":1}';
  card jsonb := '{"id":"card","type":"question","actorId":2,"stageIndex":0,"text":"范围",
    "questions":[{"id":"limit","question":"最多几次？"}]}';
  draft jsonb := '{"id":"v1","type":"summary","actorId":2,"stageIndex":0,"text":"范围待定","unverifiedItems":[],
    "nodeOutput":{"name":"范围","body":"范围待定","inputs":[],"findings":[],"decisions":[]}}';
  finding jsonb := '{"id":"check","type":"summary","actorId":3,"stageIndex":1,"text":"有疑问","unverifiedItems":[],
    "nodeOutput":{"name":"校对","body":"需确认","inputs":["v2"],"decisions":[],
      "findings":[{"id":"f","inputId":"v2","quote":"最多三次","text":"是否包括首次？"}]}}';
  action jsonb := '{"id":"close","type":"human","actorId":1,"stageIndex":1,"text":"不包括首次",
    "reviewAction":{"id":"f","action":"close","evidence":"不包括首次","basis":{"inputId":"v2","quote":"最多三次"}}}';
  bad jsonb; next jsonb;
begin
  s := s || jsonb_build_object('workflowId',(select min(id) from team_workflows where team_id=1 and enabled),
    'workflowSnapshot',jsonb_build_object('name','讨论','version',repeat('a',64),'targetDigest',repeat('b',64),
      'skipped','[]'::jsonb,'skippedIds','[]'::jsonb,'cloud',true,'allowGuestBots',false,
      'risk','{"level":2,"reasons":["常规"],"multi":false,"policy":{"workflow":"light","parallel":true,"experts":[]}}'::jsonb));
  foreach bad in array array[jsonb_set(s,'{workflowSnapshot,allowGuestBots}','"false"'),
    jsonb_set(s,'{stages,0,nodePolicy,questions}','1'),jsonb_set(s,'{stages,1,actorId}','2'),
    jsonb_set(s,'{stages,0,nodePolicy,extra}','true')] loop
    begin
      perform collab_ledger(1,1,'save','nodes',0,bad,'');
      raise exception 'invalid node policy accepted';
    exception when others then if sqlerrm not like '[INVALID_SESSION]%' then raise; end if; end;
  end loop;
  -- This independent transfer scenario uses the same workflow. The exception
  -- block rolls back its writes after all permission assertions have passed.
  begin
  next := s||'{"id":"transfer-test"}';
  perform collab_ledger(1,1,'save','transfer-test',0,next,'');
  perform collab_ledger(1,1,'acquire','transfer-test',1,null,token);
  next := next||'{"revision":1,"status":"blocked","gate":{"id":"gate","kind":"question","ownerActorId":1,"reason":"范围"},
    "messages":[{"type":"question","id":"gate","actorId":2,"stageIndex":0,"text":"范围"}]}';
  perform collab_ledger(1,1,'save','transfer-test',1,next,token);
  next := next||'{"revision":2,"gate":{"id":"handoff","kind":"question","ownerActorId":5,"reason":"@小林"},
    "messages":[{"type":"question","id":"gate","actorId":2,"stageIndex":0,"text":"范围"},
    {"type":"human","id":"assign","actorId":1,"stageIndex":0,"text":"@小林","transferTo":5},
    {"type":"question","id":"handoff","actorId":1,"stageIndex":0,"text":"@小林"}]}';
  begin
    perform collab_ledger(1,1,'save','transfer-test',2,next,token);
    raise exception 'transfer added a workflow participant';
  exception when others then if sqlerrm not like '[INVALID_TRANSFER]%' then raise; end if; end;
  perform collab_room(1,1,'transfer-test','invite','{"actorId":5}');
  begin
    perform collab_ledger(1,1,'save','transfer-test',2,next,token);
    raise exception 'guest became a workflow participant';
  exception when others then if sqlerrm not like '[INVALID_TRANSFER]%' then raise; end if; end;
  perform collab_ledger(1,1,'release','transfer-test',0,null,token);
  raise exception using errcode='P9001', message='transfer fixture complete';
  exception when sqlstate 'P9001' then null;
  end;
  perform collab_ledger(1,1,'save','nodes',0,s,'');
  perform collab_room(1,1,'nodes','invite','{"actorId":5}');
  perform set_config('request.jwt.claim.sub',guest_id,true);
  begin
    perform collab_ledger(1,5,'acquire','nodes',1,null,token);
    raise exception 'guest obtained execution lease';
  exception when insufficient_privilege then null; end;
  begin
    perform collab_ledger(1,5,'save','nodes',1,s||'{"revision":1,"name":"改名"}','');
    raise exception 'guest renamed workflow';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',owner_id,true);
  perform collab_ledger(1,1,'acquire','nodes',1,null,token);
  s := s || '{"revision":1,"status":"blocked","gate":{"id":"card","kind":"question","ownerActorId":1,"reason":"范围"}}';
  s := jsonb_set(s,'{messages}',jsonb_build_array(draft,card));
  perform collab_ledger(1,1,'save','nodes',1,s,token);
  s := (s-'gate')||'{"revision":2,"status":"running"}';
  next := jsonb_set(s,'{messages}',s->'messages'||'{"id":"answer","actorId":1,"stageIndex":0,"type":"human","text":"三次"}');
  begin
    perform collab_ledger(1,1,'save','nodes',2,next,token);
    raise exception 'free text bypassed the question sheet';
  exception when others then if sqlerrm not like '[INVALID_ANSWERS]%' then raise; end if; end;
  s := jsonb_set(next,'{messages}',jsonb_set(next->'messages','{2}',next#>'{messages,2}'||
    '{"answerTo":"card","answers":[{"id":"limit","answer":"三次"}]}'));
  perform collab_ledger(1,1,'save','nodes',2,s,token);
  draft := draft||'{"id":"v2","nodeOutput":{"name":"范围","body":"最多三次","inputs":[],"findings":[],
    "decisions":[{"cardId":"card","questionId":"limit","clause":"最多三次"}]}}';
  s := jsonb_set(s,'{messages}',s->'messages'||draft)||'{"revision":3,"stageIndex":1}';
  begin
    perform collab_ledger(1,1,'save','nodes',3,jsonb_set(s,'{messages,3,nodeOutput,decisions,0,clause}','"不存在"'),token);
    raise exception 'invented clause accepted';
  exception when others then if sqlerrm not like '[INVALID_OUTPUT]%' then raise; end if; end;
  perform collab_ledger(1,1,'save','nodes',3,s,token);
  s := s||'{"revision":4,"stageIndex":2}';
  foreach bad in array array[jsonb_set(finding,'{nodeOutput,findings,0,quote}','"不存在"'),
    jsonb_set(finding,'{nodeOutput,inputs}','["v1"]'),finding-'nodeOutput'] loop
    begin
      perform collab_ledger(1,1,'save','nodes',4,jsonb_set(s,'{messages}',s->'messages'||bad),token);
      raise exception 'invalid review output accepted';
    exception when others then if sqlerrm not like '[INVALID_OUTPUT]%' then raise; end if; end;
  end loop;
  s := jsonb_set(s,'{messages}',s->'messages'||finding);
  perform collab_ledger(1,1,'save','nodes',4,s,token);
  perform collab_ledger(1,1,'release','nodes',0,null,token);
  s := s||'{"revision":5}';
  next := jsonb_set(s,'{messages}',s->'messages'||action);
  perform set_config('request.jwt.claim.sub',guest_id,true);
  begin
    perform collab_ledger(1,5,'save','nodes',5,jsonb_set(next,'{messages,5,actorId}','5'),'');
    raise exception 'guest modified review';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',owner_id,true);
  begin
    perform collab_ledger(1,1,'save','nodes',5,jsonb_set(next,'{messages,5,approvedNodeId}','"editor"'),'');
    raise exception 'review evidence accepted as approval';
  exception when others then if sqlerrm not like '[INVALID_APPROVAL]%' then raise; end if; end;
  perform collab_ledger(1,1,'save','nodes',5,next,'');
  s := next||'{"revision":6}';
  action := action||'{"id":"again"}';
  begin
    perform collab_ledger(1,1,'save','nodes',6,jsonb_set(s,'{messages}',s->'messages'||action),'');
    raise exception 'review closed twice';
  exception when others then if sqlerrm not like '[INVALID_REVIEW]%' then raise; end if; end;
  action := jsonb_set(action #- '{reviewAction,basis}','{reviewAction,action}','"reopen"');
  next := jsonb_set(s,'{messages}',s->'messages'||action);
  begin
    perform collab_ledger(1,1,'save','nodes',6,jsonb_set(next,'{messages,5,text}','"改写"'),'');
    raise exception 'review history overwritten';
  exception when others then if sqlerrm not like '[HISTORY_CHANGED]%' then raise; end if; end;
  perform collab_ledger(1,1,'save','nodes',6,next,'');
end$$;
