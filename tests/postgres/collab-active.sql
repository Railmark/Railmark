begin;
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  body jsonb := (select snapshot from public.collab_sessions where id='flow');
  started jsonb;
begin
  started := body || '{"id":"duplicate","revision":0,"stageIndex":0,"status":"running","messages":[],"docs":[],"comments":[]}';
  begin
    perform collab_ledger(1,1,'save','duplicate',0,started,'');
    raise exception 'duplicate activation accepted';
  exception when others then
    if sqlerrm not like '[COLLAB_ACTIVE]%' then raise; end if;
  end;
  if exists(select 1 from collab_sessions where id='duplicate') or
     exists(select 1 from collab_milestones where id='duplicate') then
    raise exception 'duplicate left a session or milestone';
  end if;
  perform collab_ledger(1,1,'save','duplicate',0,started||'{"requirementId":2}','');
  perform collab_ledger(1,1,'save','duplicate',0,started||'{"requirementId":2}','');
  if (select count(*) from public.collab_sessions where id='duplicate')<>1 then
    raise exception 'retry repeated activation';
  end if;
end$$;
reset role;
do $$
declare
  status text;
  body jsonb := (select snapshot from public.collab_sessions where id='flow');
begin
  foreach status in array array['blocked','failed'] loop
    update public.collab_sessions set snapshot=body||jsonb_build_object('status',status) where id='flow';
    begin
      insert into public.collab_sessions(team_id,id,requirement_id,revision,snapshot)
        values(1,'second',1,1,body||'{"id":"second"}');
      raise exception 'recoverable session lost exclusivity';
    exception when others then
      if sqlerrm not like '[COLLAB_ACTIVE]%' then raise; end if;
    end;
  end loop;
  update public.collab_sessions set snapshot=body||'{"status":"completed"}' where id='flow';
  insert into public.collab_sessions(team_id,id,requirement_id,revision,snapshot)
    values(1,'second',1,1,body||'{"id":"second"}');
  begin
    update public.collab_sessions set snapshot=body where id='flow';
    raise exception 'completed session reactivated over an active one';
  exception when others then
    if sqlerrm not like '[COLLAB_ACTIVE]%' then raise; end if;
  end;
  if (select snapshot->>'status' from public.collab_sessions where id='flow')<>'completed' then
    raise exception 'completed session overwritten';
  end if;
end$$;
rollback;
