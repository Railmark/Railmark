reset role;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  req public.requirements;
  s jsonb := '{"id":"state-test","revision":0,"requirementId":2,"name":"状态联动","status":"running","stageIndex":0,
    "stages":[{"title":"草案","slot":"custom","actorId":2,"id":"draft","inputs":[]}],
    "messages":[],"docs":[],"comments":[],"assets":[],"creatorActorId":1}';
  next jsonb; bad jsonb; note jsonb;
  token text := gen_random_uuid()::text;
begin
  select * into req from public.requirements where team_id=1 and id=2;
  s := s || jsonb_build_object('workflowId',(select min(id) from team_workflows where team_id=1 and enabled),
    'workflowSnapshot',jsonb_build_object('name','状态联动','version',repeat('a',64),'targetDigest',repeat('b',64),
      'stateBinding',jsonb_build_object('revision',req.revision,'state',req.state),
      'onPassStates','{"draft":"in_review"}'::jsonb,'skipped','[]'::jsonb,'skippedIds','[]'::jsonb,'cloud',true,
      'risk','{"level":2,"reasons":["常规"],"multi":false,"policy":{"workflow":"light","parallel":true,"experts":[]}}'::jsonb));
  perform collab_ledger(1,1,'save','state-test',0,s,'');
  perform collab_ledger(1,1,'acquire','state-test',1,null,token);
  s := s||'{"revision":1,"status":"completed","messages":[{"id":"done","type":"summary","actorId":2,
    "stageIndex":0,"text":"完成","unverifiedItems":[]}]}';
  perform collab_ledger(1,1,'save','state-test',1,s,token);
  update requirements set state='in_review', revision=req.revision+1 where team_id=1 and id=2;
  note := jsonb_build_object('id','state','actorId',1,'stageIndex',0,'text','需求状态已更新 · in_review',
    'type','human','createdAt',clock_timestamp(),'stateApplication',jsonb_build_object('messageId','done','state','in_review','revision',req.revision+1));
  next := jsonb_set(s||'{"revision":2}','{messages}',s->'messages'||note);
  foreach bad in array array[jsonb_set(next,'{messages,1,stateApplication,messageId}','"unknown"'),
    jsonb_set(next,'{messages,1,stateApplication,revision}','9999'),jsonb_set(next,'{status}','"running"')] loop
    begin
      perform collab_ledger(1,1,'save','state-test',2,bad,token);
      raise exception 'invalid state receipt accepted';
    exception when others then if sqlerrm not like '[INVALID_SESSION]%' then raise; end if; end;
  end loop;
  perform collab_ledger(1,1,'save','state-test',2,next,token);
  if not exists(select 1 from collab_sessions where id='state-test' and snapshot#>>'{messages,1,stateApplication,state}'='in_review')
    then raise exception 'state receipt missing'; end if;
end$$;
set role authenticated;
