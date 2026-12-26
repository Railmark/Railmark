-- The fixture has just signed round 2. Keep the rest of the acceptance fixture intact.
begin;
do $$
declare
  snapshot text := (select source::text from handoff_events where team_id=1 and requirement_id=1 order by id desc limit 1);
  session_id text := gen_random_uuid()::text;
  secret text := gen_random_uuid()::text;
  old_run jsonb;
  fresh jsonb;
  body jsonb;
  lease jsonb;
  revision bigint;
begin
  perform collab_ledger(1,1,'save',session_id,0,
    jsonb_build_object('id',session_id) || '{"revision":0,"requirementId":1,"name":"研发协作","workflowId":21,
      "status":"running","stageIndex":0,"stages":[{"title":"编码","slot":"coder","actorId":3}],
      "messages":[],"docs":[],"comments":[],"assets":[]}', '');
  perform collab_ledger(1,1,'acquire',session_id,1,null,secret);
  old_run := jsonb_build_object('runId',gen_random_uuid(),'snapshot',snapshot) ||
    '{"plan":{"teamId":1,"requirementId":1,"workflow":11,"steps":[{"slot":"freeze","id":"freeze"}]},"cursor":0,"log":[]}';
  body := jsonb_build_object('schemaVersion',1,'policy','{}'::jsonb,'run',old_run);
  perform workflow_draft_save(1,'req:1',0,body::text);
  old_run := old_run || '{"revision":2,"cursor":1,"log":[{"kind":"freeze","step":{"slot":"freeze","id":"freeze"}}]}';
  body := jsonb_set(body,'{run}',old_run);
  perform workflow_transition(1,'req:1',1,body::text);
  if jsonb_array_length(workflow_current_receipts(1,'req:1')) <> 1 then raise exception 'missing freeze'; end if;
  fresh := jsonb_build_object('runId',gen_random_uuid(),'collabSessionId',session_id,
    'snapshot',snapshot,'snapshotHash',encode(sha256(convert_to(snapshot,'UTF8')),'hex')) ||
    '{"plan":{"teamId":1,"requirementId":1,"workflow":21,"steps":[{"slot":"freeze","id":"freeze"},
      {"slot":"coder","id":"coder","actorId":3}]},"cursor":0,"log":[]}';
  body := jsonb_build_object('schemaVersion',1,'policy','{}'::jsonb,'run',fresh,'previous',jsonb_build_array(old_run));
  begin
    perform workflow_collab_restart(1,'req:1',1,body::text,1,2,secret);
    raise exception 'stale CAS';
  exception when others then if sqlerrm not like '[CAS_CONFLICT]%' then raise; end if; end;
  begin
    perform workflow_collab_restart(1,'req:1',2,body::text,1,1,secret);
    raise exception 'stale signoff';
  exception when others then if sqlerrm not like '[SIGNOFF_REVISION_MISMATCH]%' then raise; end if; end;
  begin
    perform workflow_collab_restart(1,'req:1',2,(body-'previous')::text,1,2,secret);
    raise exception 'lost history';
  exception when others then if sqlerrm not like '[RECEIPT_TAMPER]%' then raise; end if; end;
  begin
    perform workflow_collab_restart(1,'req:1',2,body::text,2,2,secret);
    raise exception 'stale session';
  exception when others then if sqlerrm not like '[LEASE_EXPIRED]%' then raise; end if; end;
  begin
    perform workflow_collab_restart(1,'req:1',2,jsonb_set(body,'{run,runId}',old_run->'runId')::text,1,2,secret);
    raise exception 'reused receipt namespace';
  exception when others then if sqlerrm not like '[RUN_START_INVALID]%' then raise; end if; end;
  begin
    perform workflow_collab_restart(1,'req:1',2,body::text,1,2,gen_random_uuid()::text);
    raise exception 'wrong token accepted';
  exception when others then if sqlerrm not like '[LEASE_EXPIRED]%' then raise; end if; end;
  lease := workflow_lease_acquire(1,'req:1',2,(jsonb_set(body,'{run}',old_run)-'previous' ||
    '{"job":{"status":"queued","id":"job"}}')::text,'job');
  begin
    perform workflow_collab_restart(1,'req:1',3,body::text,1,2,secret);
    raise exception 'active lease overwritten';
  exception when others then if sqlerrm not like '[LEASE_ACTIVE]%' then raise; end if; end;
  perform workflow_lease_commit(1,'req:1',3,'',(lease->>'leaseId')::uuid,lease->>'leaseToken','release');
  revision := (workflow_record_read(1,'req:1')->>'revision')::bigint;
  perform workflow_collab_restart(1,'req:1',revision,body::text,1,2,secret);
  if (workflow_record_read(1,'req:1')->>'body')::jsonb is distinct from body or
    workflow_current_receipts(1,'req:1') <> '[]' then raise exception 'restart mismatch'; end if;
  perform workflow_transition(1,'req:1',revision+1,jsonb_set(body,'{run}',fresh ||
    '{"revision":2,"cursor":1,"log":[{"kind":"freeze","step":{"slot":"freeze","id":"freeze"}}]}')::text);
  if workflow_current_receipts(1,'req:1')#>>'{0,runId}' is distinct from fresh->>'runId' or
    jsonb_array_length(workflow_current_receipts(1,'req:1')) <> 1 then raise exception 'stale receipts'; end if;
end $$;
rollback;
