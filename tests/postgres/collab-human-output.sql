begin;
reset role;
delete from collab_sessions where requirement_id=1;
set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  token text := gen_random_uuid()::text;
  s jsonb := '{"id":"human-output","revision":0,"requirementId":1,"name":"顾问","status":"running","stageIndex":0,
    "stages":[{"title":"稳定性顾问","slot":"sre","actorId":1,"id":"sre","inputs":[]},
      {"title":"复核","slot":"custom","actorId":2,"id":"consumer","inputs":["sre"],
        "nodePolicy":{"questions":false,"review":false,"outputName":"","requirements":""}}],
    "messages":[],"docs":[],"comments":[],"assets":[],"creatorActorId":1}';
  answer jsonb := '{"id":"result","stageIndex":0,"actorId":1,"type":"human","text":"需要降低重试次数"}';
  initial jsonb;
  next jsonb;
  approval boolean;
begin
  s := s || jsonb_build_object('workflowId',(select min(id) from team_workflows where team_id=1 and enabled),
    'workflowSnapshot',jsonb_build_object('name','顾问','version',repeat('a',64),'targetDigest',repeat('b',64),
      'skipped','[]'::jsonb,'skippedIds','[]'::jsonb,'cloud',true,
      'risk','{"level":2,"reasons":[],"multi":false,"policy":{"workflow":"light","parallel":false,"experts":[]}}'::jsonb));
  answer := answer || jsonb_build_object('inputRevision',(select revision from requirements where id=1));
  initial := s;
  foreach approval in array array[false,true] loop
    begin
      s := initial;
      perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
      if approval then s := jsonb_set(s,'{stages,0,approverId}','5'); end if;
      perform collab_ledger(1,1,'save','human-output',0,s,'');
      perform collab_ledger(1,1,'acquire','human-output',1,null,token);
      s := s || '{"revision":1,"status":"blocked","gate":{"id":"question","kind":"question","ownerActorId":1,"reason":"请提交结论"},
        "messages":[{"id":"question","stageIndex":0,"actorId":1,"type":"question","text":"请提交结论"}]}';
      perform collab_ledger(1,1,'save','human-output',1,s,token);
      next := jsonb_set((s-'gate')||'{"revision":2,"status":"running","stageIndex":1}','{messages}',s->'messages'||answer);
      if approval then
        begin
          perform collab_ledger(1,1,'save','human-output',2,next,token);
          raise exception 'human input bypassed approval';
        exception when others then if sqlerrm not like '[INVALID_APPROVAL]%' then raise; end if; end;
        next := jsonb_set(s||'{"revision":2,"gate":{"id":"gate","kind":"question","ownerActorId":5,"reason":"审批","approval":true}}',
          '{messages}',s->'messages'||answer||'{"id":"gate","stageIndex":0,"actorId":1,"type":"question","text":"审批"}');
      end if;
      begin
        perform collab_ledger(1,1,'save','human-output',2,jsonb_set(next,'{messages,1,inputRevision}','-1'),token);
        raise exception 'wrong input revision';
      exception when others then if sqlerrm not like '[INVALID_OUTPUT]%' then raise; end if; end;
      perform collab_ledger(1,1,'save','human-output',2,next,token);
      if approval then
        perform collab_ledger(1,1,'release','human-output',0,null,token);
        perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
        perform collab_ledger(1,5,'acquire','human-output',3,null,token);
        if not personal_inbox(1,auth.uid())->'events' @> '[{"id":"gate:human-output:gate:gate","status":"approval"}]'
          then raise exception 'missing new approval task'; end if;
        next := jsonb_set((next-'gate')||'{"revision":3,"status":"running","stageIndex":1}','{messages}',next->'messages'||
          '{"id":"pass","stageIndex":0,"actorId":5,"type":"human","approvedNodeId":"sre","text":"确认通过"}');
        perform collab_ledger(1,5,'save','human-output',3,next,token);
        if not personal_inbox(1,auth.uid())->'events' @> '[{"id":"gate:human-output:gate:gate","outcome":"approved"}]'
          or personal_inbox(1,auth.uid())->'events' @> '[{"id":"result:human-output:pass"}]'
          then raise exception 'incorrect outcome for decider'; end if;
        perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
        if not personal_inbox(1,auth.uid())->'events' @> '[{"id":"result:human-output:pass","status":"approved","actorId":5}]'
          then raise exception 'missing result for submitter'; end if;
        perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
      end if;
      next := jsonb_set(next||jsonb_build_object('revision',(next->>'revision')::int+1,'status','completed'),'{messages}',
        next->'messages'||'{"id":"consumer","stageIndex":1,"actorId":2,"type":"summary","text":"复核","unverifiedItems":[],
        "nodeOutput":{"name":"复核","body":"复核","inputs":["result"],"findings":[],"decisions":[]}}');
      perform collab_ledger(1,case when approval then 5 else 1 end,'save','human-output',(next->>'revision')::int,next,token);
      raise exception 'discard test session';
    exception when others then if sqlerrm<>'discard test session' then raise; end if; end;
  end loop;
end$$;
rollback;
