-- This is called only after the existing collaboration ledger has validated
-- the transition. Lease churn and ordinary chat leave the inbox untouched.
create or replace function private.inbox_gate_source(body jsonb)
returns jsonb language sql immutable set search_path=pg_catalog as $$
  with transcript as (
    select v,n from jsonb_array_elements(body->'messages') with ordinality m(v,n)
  )
  select v from transcript
    where v->'id'=body#>'{gate,id}' or (
      v#>>'{intervention,kind}'='assign' and v#>'{intervention,targetId}'=body#>'{gate,ownerActorId}'
      and v->'stageIndex'=body->'stageIndex'
      and n>(select max(n) from transcript where v->'id'=body#>'{gate,id}'))
    order by n desc limit 1
$$;
revoke all on function private.inbox_gate_source(jsonb) from public,anon,authenticated;

create or replace function private.inbox_record_gate(t bigint, rid bigint, sid text, body jsonb)
returns void language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare
  gate jsonb:=body->'gate';
  source jsonb:=private.inbox_gate_source(body);
  card text:=gate->>'id';
  event text:='gate:'||sid||':'||card||':'||coalesce(source->>'id',card);
  posted timestamptz;
begin
  if gate is null then return; end if;
  -- Older messages may have no timestamp. Never invalidate a valid ledger write
  -- because an old client provided a malformed presentation date.
  begin
    posted:=(source->>'createdAt')::timestamptz;
  exception when invalid_datetime_format or datetime_field_overflow or invalid_time_zone_displacement_value then
    posted:=null;
  end;
  insert into private.inbox_entries(team_id,account_id,recipient,event_id,kind,requirement_id,
    session_id,message_id,status,actor_id,created_at)
  select t,a.user_id,a.id,event,'gate',rid,sid,card,
    case when gate->'approval'='true' then 'approval' else gate->>'kind' end,
    (source->>'actorId')::bigint,coalesce(posted,clock_timestamp())
  from team_actors a join team_members m using(team_id,user_id)
  where a.team_id=t and a.id=(gate->>'ownerActorId')::bigint and a.enabled and a.kind='human'
  on conflict do nothing;
end$$;
revoke all on function private.inbox_record_gate(bigint,bigint,text,jsonb) from public,anon,authenticated;

create or replace function private.inbox_collab_changed()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
  t bigint:=new.team_id;
  sid text:=new.id;
  body jsonb:=new.snapshot;
  prior jsonb:=old.snapshot;
  gate jsonb:=prior->'gate';
  card text:=gate->>'id';
  owner_id bigint:=(gate->>'ownerActorId')::bigint;
  m jsonb:=body#>'{messages,-1}';
  node jsonb:=prior->'stages'->((prior->>'stageIndex')::int);
  sender bigint;
  outcome_code text;
  request jsonb;
  assigned text;
  acting bigint:=private.discussion_actor(t);
begin
  if gate is not distinct from body->'gate' or
      (gate->'id'=body#>'{gate,id}' and gate->'ownerActorId'=body#>'{gate,ownerActorId}') then
    return new;
  end if;
  -- An in-room confirmation temporarily hides its previous gate. Confirming
  -- restores the original assignment without changing its identity or read time.
  if gate is not null and m#>'{intervention,previousGate}' is distinct from gate then
    assigned:=coalesce(private.inbox_gate_source(prior)->>'id',card);
    if m#>>'{intervention,kind}'='assign' or (
        body#>'{messages,-2,transferTo}'=body#>'{gate,ownerActorId}' and body#>'{gate,id}'=m->'id') then
      outcome_code:='transferred';
    elsif m#>>'{intervention,kind}'='confirm' and m#>>'{intervention,requestId}'=card then
      select v into request from jsonb_array_elements(prior->'messages') v
        where v->>'id'=card and v#>>'{intervention,kind}'='request';
      sender:=(request->>'actorId')::bigint;
      outcome_code:=case when m#>'{intervention,accepted}'='true' then 'approved' else 'rejected' end;
    elsif gate->'approval'='true' and private.collab_reconfirm(prior,body) then
      -- Changed source evidence automatically returns the workflow to the
      -- confirmation step. This is not a reviewer rejection.
      outcome_code:='superseded';
    elsif m->>'type'='human' and m->'actorId'=gate->'ownerActorId'
      and jsonb_array_length(body->'messages')>jsonb_array_length(prior->'messages') then
      if gate->'approval'='true' and m->'approvedNodeId'=node->'id' then
        outcome_code:='approved';
      elsif gate->'approval'='true' and m->'returnTo'=body->'stageIndex'
        and node->'rejectTo'=body->'stages'->((body->>'stageIndex')::int)->'id' then
        outcome_code:='rejected';
      elsif gate->>'kind'='acceptance' and not body ? 'gate' and
        (body->>'status'='completed' or (body->>'stageIndex')::int>(prior->>'stageIndex')::int) then
        outcome_code:='approved';
      end if;
      -- The actual producer is the human submission immediately before an
      -- approval card when available, otherwise the assigned producer.
      select (prev->>'actorId')::bigint into sender
        from jsonb_array_elements(prior->'messages') with ordinality item(v,n)
        cross join lateral (select prior->'messages'->(item.n::int-2) as prev) p
        where v->>'id'=card and n>1 and gate->'approval'='true' and prev->>'type'='human';
      if sender is null then
        select case when a.kind='bot' then (prior->>'creatorActorId')::bigint else a.id end into sender
          from team_actors a where a.team_id=t and a.id::text=node->>'actorId';
      end if;
    end if;
    update private.inbox_entries set outcome=coalesce(outcome_code,'completed'),
      read_at=case when acting=owner_id and outcome_code is distinct from 'transferred'
        and outcome_code is distinct from 'superseded' then coalesce(read_at,now()) else read_at end
      where team_id=t and session_id=sid and recipient=owner_id
        and event_id='gate:'||sid||':'||card||':'||assigned and outcome is null;

    if outcome_code in ('approved','rejected') and sender<>owner_id then
      insert into private.inbox_entries(team_id,account_id,recipient,event_id,kind,requirement_id,
        session_id,message_id,status,actor_id)
      select t,a.user_id,a.id,'result:'||sid||':'||(m->>'id'),'result',new.requirement_id,
        sid,m->>'id',outcome_code,owner_id
      from team_actors a join team_members tm using(team_id,user_id)
      where a.team_id=t and a.id=sender and a.kind='human' and a.enabled
      on conflict do nothing;
    end if;
  end if;
  if body ? 'gate' then perform private.inbox_record_gate(t,new.requirement_id,sid,body); end if;
  return new;
end$$;
revoke all on function private.inbox_collab_changed() from public,anon,authenticated;
create or replace trigger inbox_collab_changed after insert or update of snapshot on public.collab_sessions
  for each row execute function private.inbox_collab_changed();

-- On upgrade seed only verifiable current assignments. Never infer results
-- from old transcript text or replay the entire message history.
do $$
declare s record;
begin
  for s in select * from public.collab_sessions where snapshot->>'status'='blocked' loop
    perform private.inbox_record_gate(s.team_id,s.requirement_id,s.id,s.snapshot);
  end loop;
end$$;
