set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  s jsonb := '{"id":"room","revision":0,"requirementId":1,"name":"讨论","status":"running","stageIndex":0,
    "stages":[{"title":"主持","slot":"clarifier","actorId":2}],"messages":[],"docs":[],"comments":[],"assets":[]}';
  message jsonb := '{"id":"5e387c8f-2512-44ec-9156-677fb0bccc03","text":"@小林 请核对","mentions":[5]}';
  reply jsonb := '{"id":"5e387c8f-2512-44ec-9156-677fb0bccc04","text":"收到","mentions":[],"replyTo":"5e387c8f-2512-44ec-9156-677fb0bccc03"}';
  lease text := gen_random_uuid()::text;
  result jsonb;
begin
  perform collab_ledger(1,1,'save','room',0,s,'');
  perform collab_ledger(1,1,'acquire','room',1,null,lease);
  s := s || '{"revision":1,"status":"blocked","gate":{"id":"question","kind":"question","ownerActorId":1,"reason":"范围"},
    "messages":[{"type":"question","id":"question","actorId":2,"stageIndex":0,"text":"范围"}]}';
  perform collab_ledger(1,1,'save','room',1,s,lease);
  begin
    perform collab_room(1,1,'room','send',message);
    raise exception 'mention added a member';
  exception when others then if sqlerrm not like '[INVALID_ACTOR]%' then raise; end if; end;
  begin
    perform collab_room(1,1,'room','invite','{"actorId":3}');
    raise exception 'invited a bot';
  exception when others then if sqlerrm not like '[INVALID_ACTOR]%' then raise; end if; end;
  perform collab_room(1,1,'room','invite','{"actorId":5}');
  perform collab_room(1,1,'room','send',message);
  result := collab_room(1,1,'room','send',message);
  if jsonb_array_length(result->'messages')<>2 or result#>>'{messages,1,received}'<>'false'
    or not result->'invitedIds' @> '[5]' then raise exception 'duplicate message or sender notified'; end if;
  begin
    perform collab_room(1,1,'room','send',message||'{"text":"其他内容"}');
    raise exception 'message overwritten';
  exception when others then if sqlerrm not like '[INVALID_MESSAGE]%' then raise; end if; end;
  perform collab_room(1,1,'room','prefer','{"pinnedAt":123,"nickname":"私有昵称"}');
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
  begin
    perform collab_room(1,1,'room','list','{}');
    raise exception 'impersonation';
  exception when insufficient_privilege then null; end;
  result := collab_room(1,5,'room','list','{}');
  if result->'preference'<>'{}' or result#>>'{messages,0,received}'<>'true'
    or result#>>'{messages,1,received}'<>'true' then raise exception 'invitation or notification missing'; end if;
  result := personal_inbox(1,auth.uid(),array['group:room:'||(message->>'id'),'activity:room:question']);
  if not (result->'readIds' ? ('group:room:'||(message->>'id'))) or not (result->'readIds' ? 'activity:room:question')
     or collab_room(1,5,'room','list','{}')->>'readThrough'<>'0' then
    raise exception 'inbox receipts advanced room or missing receipts';
  end if;
  result := collab_room(1,5,'room','send',reply);
  if result#>>'{messages,2,replyActorId}'<>'1' then raise exception 'invalid reply author'; end if;
  result := collab_room(1,5,'room','send',reply||'{"id":"5e387c8f-2512-44ec-9156-677fb0bccc05","replyTo":"question"}');
  if result#>>'{messages,3,replyActorId}'<>'2' then raise exception 'workflow reference failed'; end if;
  begin
    perform collab_room(1,5,'room','send',reply||'{"id":"5e387c8f-2512-44ec-9156-677fb0bccc06","replyTo":"draft"}');
    raise exception 'cross-session reference';
  exception when others then if sqlerrm not like '[INVALID_REPLY]%' then raise; end if; end;
  perform collab_room(1,5,'room','read','{"through":2}');
  result := collab_room(1,5,'room','read','{"through":1}');
  if result->>'readThrough'<>'2' then raise exception 'read cursor regressed'; end if;
  perform collab_room(1,5,'room','remove','{"actorId":5}');
  if personal_inbox(1,auth.uid())->'readIds' ? ('group:room:'||(message->>'id')) then
    raise exception 'revoked room receipts still visible';
  end if;
  begin
    perform personal_inbox(1,auth.uid(),array['activity:room:question']);
    raise exception 'revoked member wrote receipt';
  exception when others then if sqlerrm not like '消息已失效%' then raise; end if; end;
  begin
    perform collab_room(1,5,'room','send',reply);
    raise exception 'former participant posted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
  result := collab_room(1,1,'','list','{}')->'room';
  if result#>>'{preference,nickname}'<>'私有昵称' or result->>'readThrough'<>'0'
    or result#>>'{messages,2,received}'<>'true' then raise exception 'recipient settings were shared'; end if;
  if not exists(select 1 from collab_sessions where id='room' and revision=2 and lease_actor=1 and snapshot=s)
    then raise exception 'room touched workflow revision or lease'; end if;
  perform collab_ledger(1,1,'release','room',0,null,lease);
  perform collab_room(1,1,'room','invite','{"actorId":5}');
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
  begin
    perform collab_ledger(1,5,'save','room',2,s||'{"revision":2,"name":"改名"}','');
    raise exception 'legacy guest renamed workflow';
  exception when insufficient_privilege then null; end;
  begin
    perform collab_ledger(1,5,'acquire','room',2,null,lease);
    raise exception 'legacy guest obtained execution lease';
  exception when insufficient_privilege then null; end;
  perform collab_room(1,5,'room','remove','{"actorId":5}');
  perform collab_ledger(1,5,'acquire','room',2,null,lease);
  perform collab_ledger(1,5,'release','room',0,null,lease);
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
end$$;

do $$
declare
  s jsonb := '{"id":"flow","revision":0,"requirementId":1,"name":"讨论","status":"running","stageIndex":0,
    "stages":[{"title":"主持","slot":"clarifier","actorId":2,"id":"host","inputs":[],"approverId":5},
      {"title":"确认","slot":"freeze","actorId":1,"id":"freeze","inputs":["host"]}],
    "messages":[],"docs":[],"comments":[],"assets":[],"creatorActorId":1}';
  token text := gen_random_uuid()::text;
  transfer jsonb := '[{"type":"human","actorId":1,"id":"t","text":"@小林","stageIndex":0,"transferTo":5},
    {"type":"question","id":"q2","actorId":1,"stageIndex":0,"text":"@小林"}]';
  next jsonb;
begin
  insert into team_workflows(team_id,name) values(1,'群聊测试');
  s := s || jsonb_build_object('workflowId',(select min(id) from team_workflows where team_id=1 and enabled),
    'workflowSnapshot',jsonb_build_object('name','讨论','version',repeat('a',64),'targetDigest',repeat('b',64),
      'skipped','[]'::jsonb,'skippedIds','[]'::jsonb,'cloud',true,'allowInvites',false,
      'risk','{"level":2,"reasons":["常规"],"multi":false,"policy":{"workflow":"light","parallel":true,"experts":[]}}'::jsonb));
  begin
    perform collab_ledger(1,1,'save','flow',0,s||'{"creatorActorId":5}','');
    raise exception 'forged creator';
  exception when others then if sqlerrm not like '[INVALID_SESSION]%' then raise; end if; end;
  perform collab_ledger(1,1,'save','flow',0,s,'');
  perform collab_ledger(1,1,'acquire','flow',1,null,token);
  s := s || '{"revision":1,"status":"blocked","gate":{"id":"q","kind":"question","ownerActorId":1,"reason":"范围"},
    "messages":[{"type":"question","id":"q","actorId":2,"stageIndex":0,"text":"范围"}]}';
  perform collab_ledger(1,1,'save','flow',1,s,token);
  s := s || '{"revision":2}';
  next := s || jsonb_build_object('messages',s->'messages'||transfer,
    'gate','{"id":"q2","kind":"question","ownerActorId":5,"reason":"@小林"}'::jsonb);
  begin
    perform collab_ledger(1,1,'save','flow',2,next#-'{messages,1,transferTo}',token);
    raise exception 'silent transfer';
  exception when others then if sqlerrm not like '[INVALID_TRANSFER]%' then raise; end if; end;
  perform collab_ledger(1,1,'save','flow',2,next,token);
  perform collab_ledger(1,1,'release','flow',0,null,token);
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
  perform collab_ledger(1,5,'acquire','flow',3,null,token);
  s := (next-'gate') || '{"revision":3,"status":"running"}';
  s := jsonb_set(s,'{messages}',s->'messages'||'{"type":"human","actorId":5,"id":"ack","text":"补充","stageIndex":0}');
  perform collab_ledger(1,5,'save','flow',3,s,token);
  s := s || '{"revision":4,"status":"blocked","gate":{"id":"q3","kind":"question","ownerActorId":5,"reason":"审批","approval":true}}';
  s := jsonb_set(s,'{messages}',s->'messages'||'[{"type":"summary","id":"ok","actorId":2,"stageIndex":0,"text":"完成","unverifiedItems":[]},
    {"type":"question","id":"q3","actorId":2,"stageIndex":0,"text":"审批"}]');
  perform collab_ledger(1,5,'save','flow',4,s,token);
  next := (s-'gate') || '{"revision":5,"status":"running","stageIndex":1}';
  next := jsonb_set(next,'{messages}',next->'messages'||'{"type":"human","id":"yes","actorId":5,"stageIndex":0,"text":"同意","approvedNodeId":"host"}');
  begin
    perform collab_ledger(1,5,'save','flow',5,next#-'{messages,6,approvedNodeId}',token);
    raise exception 'approval bypassed';
  exception when others then if sqlerrm not like '[INVALID_APPROVAL]%' then raise; end if; end;
  perform collab_ledger(1,5,'save','flow',5,next,token);
  perform collab_ledger(1,5,'release','flow',0,null,token);
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
end$$;
