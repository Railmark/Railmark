-- A handoff has one current responsibility. Returning or confirming produces
-- one new row for engineering, never a second copy of the same decision.
create or replace function private.inbox_sync_handoff(t bigint, rid bigint, decision boolean)
returns void language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare
  last_event handoff_events;
  item requirements;
  b jsonb; phase text; action_name text; outcome_code text;
  product bigint; engineer bigint; owner_id bigint; signer bigint;
  rev bigint; ordinal bigint; event text;
begin
  select * into last_event from handoff_events where team_id=t and requirement_id=rid and body->>'action'<>'draft'
    order by id desc limit 1;
  if not found then return; end if;
  select * into item from requirements where team_id=t and id=rid;
  if not found then return; end if;
  b:=last_event.body;
  rev:=(b->>'revision')::bigint;
  product:=(b->>'productActorId')::bigint;
  engineer:=(b->>'engineerId')::bigint;
  signer:=(b->>'actorId')::bigint;
  action_name:=b->>'action';
  phase:=b->>'status';

  if item.state='canceled' or phase='canceled' then
    outcome_code:='canceled';
  elsif phase='continued' then
    outcome_code:='completed';
  elsif phase='transfer' or not private.valid_actor(t,product,true) or not private.valid_actor(t,engineer,true) then
    outcome_code:='transferred';
  else
    if last_event.source is distinct from private.split_source(t,rid) then phase:='stale'; end if;
    owner_id:=case when phase='product' then product else engineer end;
    select count(*) into ordinal from handoff_events where team_id=t and requirement_id=rid
      and body->>'revision'=rev::text and body->>'action'<>'draft';
    event:='handoff:'||rid||':'||rev||':'||phase||':'||ordinal;
    outcome_code:=case
      when not decision then 'superseded'
      when action_name='transfer' then 'transferred'
      when action_name='confirm' then 'approved'
      when action_name='return' then 'rejected'
      when action_name='submit' then 'completed'
      else 'superseded' end;
  end if;

  update private.inbox_entries set outcome=outcome_code,
    read_at=case when decision and signer=recipient and action_name in ('continue','submit','confirm','return')
      then coalesce(read_at,now()) else read_at end
    where team_id=t and requirement_id=rid and kind='handoff' and outcome is null and event_id is distinct from event;
  if owner_id is null then return; end if;

  -- Reverting a source edit can restore an existing active round. Keep its
  -- original read time, sequence and date, even after a freeze/reopen.
  insert into private.inbox_entries(team_id,account_id,recipient,event_id,kind,requirement_id,revision,
    actor_id,status,created_at)
  select t,a.user_id,a.id,event,'handoff',rid,rev,case when phase<>'stale' then signer end,phase,
    case when phase='stale' then clock_timestamp() else coalesce((b->>'createdAt')::timestamptz,now()) end
  from team_actors a join team_members m using(team_id,user_id)
  where a.team_id=t and a.id=owner_id and a.kind='human' and a.enabled
  on conflict(team_id,account_id,recipient,event_id) do update set outcome=null
    where inbox_entries.outcome is not null;
end$$;
revoke all on function private.inbox_sync_handoff(bigint,bigint,boolean) from public,anon,authenticated;

create or replace function private.inbox_handoff_changed()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if new.body->>'action'<>'draft' then
    perform private.inbox_sync_handoff(new.team_id,new.requirement_id,true);
  end if;
  return new;
end$$;
revoke all on function private.inbox_handoff_changed() from public,anon,authenticated;
create or replace trigger inbox_handoff_changed after insert on public.handoff_events
  for each row execute function private.inbox_handoff_changed();

-- split_source includes parent and child titles, implementation, scope and
-- acceptance. Lease, schedule and log updates must not create new assignments.
create or replace function private.inbox_handoff_source_changed()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if tg_op='UPDATE' and (old.title,old.implementation,old.scope,old.acceptance,old.state,old.parent_id)
      is not distinct from (new.title,new.implementation,new.scope,new.acceptance,new.state,new.parent_id)
      then return new; end if;
  if tg_op<>'INSERT' and old.parent_id is not null and
    (tg_op='DELETE' or old.parent_id is distinct from new.parent_id) then
    perform private.inbox_sync_handoff(old.team_id,old.parent_id,false);
  end if;
  if tg_op<>'DELETE' and (tg_op='UPDATE' or new.parent_id is not null) then
    perform private.inbox_sync_handoff(new.team_id,coalesce(new.parent_id,new.id),false);
  end if;
  return null;
end$$;
revoke all on function private.inbox_handoff_source_changed() from public,anon,authenticated;
create or replace trigger inbox_handoff_source_changed after insert or delete or
  update of title,implementation,scope,acceptance,state,parent_id on public.requirements
  for each row execute function private.inbox_handoff_source_changed();

do $$
declare h record;
begin
  for h in select distinct team_id,requirement_id from public.handoff_events loop
    perform private.inbox_sync_handoff(h.team_id,h.requirement_id,false);
  end loop;
end$$;
