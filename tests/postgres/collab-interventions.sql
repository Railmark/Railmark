begin;
set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  token text := gen_random_uuid()::text;
  sid text := 'interventions';
  s jsonb := '{"id":"interventions","revision":0,"requirementId":1,"name":"顾问","status":"running","stageIndex":0,
    "stages":[{"id":"sre","slot":"sre","title":"顾问","actorId":1,"inputs":[]},
      {"id":"bot","slot":"custom","title":"检查","actorId":2,"inputs":["sre"]}],
    "messages":[],"docs":[],"comments":[],"assets":[],"creatorActorId":1}';
  note jsonb := '{"type":"human","stageIndex":0,"actorId":1,"createdAt":"2026-12-27T01:00:00Z"}';
  source jsonb := '{"id":"6516073e-08c6-4014-a0ed-f99dac7f3be1","text":"降低重试次数","mentions":[],"replyTo":"question"}';
  origin jsonb;
  next jsonb;
  request jsonb;
  req int := (select revision from requirements where id=1);
  version jsonb := jsonb_build_object('requirementRevision',req);
begin
  insert into team_workflows(team_id,name) values(1,'改派与采纳');
  s := s || jsonb_build_object('workflowId',(select max(id) from team_workflows where team_id=1 and enabled),
    'workflowSnapshot',jsonb_build_object('name','顾问','version',repeat('a',64),'targetDigest',repeat('b',64),
      'skipped','[]'::jsonb,'skippedIds','[]'::jsonb,'cloud',true,
      'risk','{"level":2,"reasons":[],"multi":false,"policy":{"workflow":"light","parallel":false,"experts":[]}}'::jsonb));
  perform collab_ledger(1,1,'save',sid,0,s,'');
  perform collab_ledger(1,1,'acquire',sid,1,null,token);
  s := s || '{"revision":1,"status":"blocked","gate":{"id":"question","kind":"question","ownerActorId":1,"reason":"请提交结论"},
    "messages":[{"id":"question","stageIndex":0,"actorId":1,"type":"question","text":"请提交结论"}]}';
  perform collab_ledger(1,1,'save',sid,1,s,token);
  perform collab_room(1,1,sid,'invite','{"actorId":5}');
  perform collab_room(1,1,sid,'send',source);
  origin := version||jsonb_build_object('roomId',source->'id','authorId',1,'seq',2);
  note := note||'{"id":"adopt","text":"降低重试次数"}';
  next := jsonb_set(s||'{"revision":2}','{messages}',s->'messages'||(note||jsonb_build_object('intervention',origin||'{"kind":"adopt","revision":2}')));
  begin
    perform collab_ledger(1,1,'save',sid,2,jsonb_set(next,'{messages,1,text}','"伪造"'),token);
    raise exception 'forged input';
  exception when others then if sqlerrm not like '[INVALID_INTERVENTION]%' then raise; end if; end;
  perform collab_ledger(1,1,'save',sid,2,next,token);
  if not (personal_inbox(1,auth.uid(),array['gate:interventions:question:question'])->'readIds'
      ? 'gate:interventions:question:question') then raise exception 'missing initial gate'; end if;
  s := next;
  request := origin||'{"kind":"request","targetId":5,"quotedText":"降低重试次数","revision":3}'||jsonb_build_object('previousGate',s->'gate');
  next := jsonb_set(s||'{"revision":3,"gate":{"id":"req","ownerActorId":5,"reason":"是否同意","kind":"question"}}',
    '{messages}',s->'messages'||(note||'{"id":"req","text":"是否同意"}'||jsonb_build_object('intervention',request)));
  perform collab_ledger(1,1,'save',sid,3,next,token);
  perform collab_ledger(1,1,'release',sid,0,null,token);
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
  perform collab_ledger(1,5,'acquire',sid,4,null,token);
  if not personal_inbox(1,auth.uid())->'events' @> '[{"id":"gate:interventions:req:req","kind":"gate"}]'
    then raise exception 'missing personal request'; end if;
  begin
    perform collab_ledger(1,5,'save',sid,4,jsonb_set(next||'{"revision":4}','{messages}',next->'messages'||'{"id":"forged","type":"human","actorId":5,"stageIndex":0,"text":"越权"}'),token);
    raise exception 'bypassed request';
  exception when others then if sqlerrm not like '[INVALID_INTERVENTION]%' then raise; end if; end;
  next := jsonb_set(s||'{"revision":4}','{messages}',next->'messages'||(note||'{"id":"confirm","actorId":5,"text":"同意"}'||
    jsonb_build_object('intervention',version||'{"kind":"confirm","requestId":"req","accepted":true,"revision":4}')));
  perform collab_ledger(1,5,'save',sid,4,next,token);
  perform collab_ledger(1,5,'release',sid,0,null,token);
  perform collab_room(1,5,sid,'remove','{"actorId":5}');
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
  perform collab_ledger(1,1,'acquire',sid,5,null,token);
  if not personal_inbox(1,auth.uid())->'events' @> '[{"id":"result:interventions:confirm","kind":"result","status":"approved"}]'
    or not (personal_inbox(1,auth.uid())->'readIds' ? 'gate:interventions:question:question')
    or (select count(*) from jsonb_array_elements(personal_inbox(1,auth.uid())->'events') e
      where e->>'sessionId'=sid and e->>'kind'='gate')<>1 then raise exception 'restored gate or result incorrect'; end if;
  s := next;
  next := jsonb_set(s||'{"revision":5}','{messages}',s->'messages'||(note||'{"id":"assign","text":"交给新成员"}'||
    jsonb_build_object('intervention',version||'{"kind":"assign","targetId":5,"field":"actorId","from":1,"revision":5}')));
  next := jsonb_set(jsonb_set(next,'{stages,0,actorId}','5'),'{gate,ownerActorId}','5');
  begin
    perform collab_ledger(1,1,'save',sid,5,jsonb_set(next,'{stages,1,actorId}','5'),token);
    raise exception 'changed unrelated node';
  exception when others then if sqlerrm not like '[INVALID_INTERVENTION]%' then raise; end if; end;
  perform collab_ledger(1,1,'save',sid,5,next,token);
  if not personal_inbox(1,auth.uid())->'events' @> '[{"id":"gate:interventions:question:question","outcome":"transferred"}]'
    then raise exception 'original gate still active'; end if;
  perform collab_ledger(1,1,'release',sid,0,null,token);
  perform collab_ledger(1,1,'acquire',sid,6,null,token);
  begin
    perform collab_ledger(1,1,'save',sid,6,jsonb_set((next-'gate')||'{"revision":6,"stageIndex":1,"status":"running"}',
      '{messages}',next->'messages'||(note||'{"id":"result","text":"完成"}'||jsonb_build_object('inputRevision',req))),token);
    raise exception 'former executor advanced';
  exception when others then if sqlerrm not like '[INVALID_SESSION]%' and sqlerrm not like '[GATE_DENIED]%' then raise; end if; end;
  perform collab_ledger(1,1,'release',sid,0,null,token);
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
  if not personal_inbox(1,auth.uid())->'events' @> '[{"id":"gate:interventions:question:assign","messageId":"question"}]'
    or personal_inbox(1,auth.uid())->'readIds' ? 'gate:interventions:question:assign'
    then raise exception 'missing new assignment or inherited read state'; end if;
  if not (collab_room(1,5,sid,'list','{}')->>'isMember')::boolean then raise exception 'missing member'; end if;
  perform collab_ledger(1,5,'acquire',sid,6,null,token);
  next := jsonb_set((next-'gate')||'{"revision":6,"stageIndex":1,"status":"running"}','{messages}',
    next->'messages'||(note||'{"id":"result","actorId":5,"text":"完成"}'||jsonb_build_object('inputRevision',req)));
  perform collab_ledger(1,5,'save',sid,6,next,token);
  if not (personal_inbox(1,auth.uid())->'readIds' ? 'gate:interventions:question:assign')
    then raise exception 'handled gate not read'; end if;
end$$;
rollback;
