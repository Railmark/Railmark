-- Commands have a per-run key. The live executor claims the queue once under
-- the session lock; no new command can enter between claim and handoff.
create table private.collab_turn_queue (
  team_id bigint, session_id text, run_id text, plan_id text,
  items jsonb not null default '[]', claimed boolean not null default false,
  primary key(team_id,session_id,run_id),
  foreign key(team_id,session_id) references public.collab_sessions(team_id,id) on delete cascade
);
revoke all on private.collab_turn_queue from public,anon,authenticated;
create function public.collab_turn_queue(p_team bigint,p_actor bigint,p_session text,p_turn jsonb,p_command text,p_item jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  s public.collab_sessions;
  plan jsonb;
  stage jsonb;
  queue private.collab_turn_queue;
  row jsonb;
begin
  perform 1 from teams where id=p_team for share;
  if private.discussion_actor(p_team) is distinct from p_actor or p_actor is null then
    raise exception '[ROOM_DENIED] 无权补充指令' using errcode='42501';
  end if;
  select * into s from collab_sessions where team_id=p_team and id=p_session for update;
  if s.id is null or not exists(select 1 from private.room_people(p_team,p_session,s.snapshot)
      where actor_id=p_actor and human and not invited) then
    raise exception '[ROOM_DENIED] 无权补充指令' using errcode='42501';
  end if;
  perform private.workflow_resolve_access(p_team,'req:'||s.requirement_id,true);
  plan := s.snapshot#>'{messages,-1}';
  stage := s.snapshot->'stages'->((s.snapshot->>'stageIndex')::int);
  if s.lease_expires is null or s.lease_expires<=clock_timestamp() or s.snapshot->>'status'<>'running'
    or plan->>'type' is distinct from 'plan' or plan ?| array['consultationId','commentIndex']
    or plan->'stageIndex' is distinct from s.snapshot->'stageIndex' or plan->'actorId' is distinct from stage->'actorId'
    or stage ? 'wave' or coalesce(s.snapshot->>'runId','')='' or p_turn is distinct from jsonb_build_object(
      'runId',s.snapshot->'runId','actorId',stage->'actorId','stageIndex',s.snapshot->'stageIndex','planId',plan->'id')
    or coalesce(p_command,'') not in ('claim','list','queue','cancel') or not exists(
      select 1 from team_actors where team_id=p_team and id::text=stage->>'actorId' and enabled and kind='bot' and bot_engine<>'pi')
    or (p_command='claim' and s.lease_actor is distinct from p_actor)
    then raise exception '[STALE_TURN] 本轮已结束或当前无法补充'; end if;
  select * into queue from private.collab_turn_queue where team_id=p_team and session_id=p_session and run_id=p_turn->>'runId';
  if queue.plan_id is not null and queue.plan_id<>plan->>'id' then raise exception '[STALE_TURN] 轮次已变化'; end if;
  if p_command='list' then return coalesce(queue.items,'[]'); end if;
  if queue.claimed and p_command='claim' then return queue.items; end if;
  if queue.claimed then raise exception '[STALE_TURN] 本轮已结束或当前无法补充'; end if;
  if p_command='queue' then
    if jsonb_typeof(p_item) is distinct from 'object' or p_item - array['id','actorId','text','action']<>'{}'
      or jsonb_typeof(p_item->'id') is distinct from 'string' or length(p_item->>'id') not between 1 and 128
      or jsonb_typeof(p_item->'text') is distinct from 'string' or btrim(p_item->>'text')=''
      or length(p_item->>'text')>2000 or p_item->'actorId' is distinct from to_jsonb(p_actor)
      or coalesce(p_item->>'action','') not in ('follow_up','steer') or jsonb_array_length(queue.items)>=4
      or exists(select 1 from jsonb_array_elements(queue.items) v where v->'id'=p_item->'id')
      then raise exception '[INVALID_TURN] 补充内容无效'; end if;
    perform private.workflow_scan_safe(p_item);
    queue.items := coalesce(queue.items,'[]')||p_item;
  elsif p_command='cancel' then
    select v into row from jsonb_array_elements(queue.items) v where v->'id'=p_item->'id' and v->'actorId'=to_jsonb(p_actor);
    if row is null then raise exception '[ROOM_DENIED] 仅发送人可撤销补充'; end if;
    select coalesce(jsonb_agg(v order by n),'[]') into queue.items
      from jsonb_array_elements(queue.items) with ordinality m(v,n) where v<>row;
  elsif queue.items is null then
    queue.items := '[]';
  end if;
  insert into private.collab_turn_queue(team_id,session_id,run_id,plan_id,items,claimed)
    values(p_team,p_session,p_turn->>'runId',plan->>'id',queue.items,p_command='claim')
    on conflict(team_id,session_id,run_id) do update set items=excluded.items,claimed=excluded.claimed;
  return queue.items;
end$$;
revoke all on function public.collab_turn_queue(bigint,bigint,text,jsonb,text,jsonb) from public,anon,authenticated;
grant execute on function public.collab_turn_queue(bigint,bigint,text,jsonb,text,jsonb) to authenticated;

create function private.collab_turn_handoff()
returns trigger language plpgsql set search_path=pg_catalog as $$
declare
  q private.collab_turn_queue;
  note jsonb := new.snapshot#>'{messages,-1}';
  gate jsonb := old.snapshot->'gate';
  prefix text := '执行中补充 · ';
  item jsonb;
begin
  if old.snapshot is not distinct from new.snapshot then return new; end if;
  if old.snapshot#>>'{gate,reason}' like prefix||'%' and old.snapshot->'gate' is distinct from new.snapshot->'gate'
    and (new.snapshot->>'status'<>'running' or new.snapshot ? 'gate'
      or new.snapshot->'stageIndex' is distinct from old.snapshot->'stageIndex'
      or note->'actorId' is distinct from gate->'ownerActorId' or note->>'type' is distinct from 'human'
      or note->'returnTo' is distinct from old.snapshot->'stageIndex' or note->'text' is distinct from gate->'reason'
      or note - array['id','actorId','type','stageIndex','text','returnTo','createdAt']<>'{}'
      or new.snapshot->'messages' is distinct from old.snapshot->'messages'||note) then
    raise exception '[STALE_TURN] 请确认本轮补充指令';
  end if;
  select * into q from private.collab_turn_queue
    where team_id=old.team_id and session_id=old.id and run_id=old.snapshot->>'runId';
  if q.run_id is null or old.snapshot#>'{messages,-1}'=note then return new; end if;
  if jsonb_array_length(q.items)>0 and note->>'type'='failed' then
    for item in select value from jsonb_array_elements(q.items) loop
      if position(item->>'text' in note->>'text')=0 then raise exception '[STALE_TURN] 本轮补充指令未留存'; end if;
    end loop;
  elsif jsonb_array_length(q.items)>0 then
    if not q.claimed or new.snapshot#>>'{gate,reason}' is distinct from note->>'text'
      or note->>'text' not like prefix||q.run_id||' · %' or note->>'type'<>'question'
      or note->'id' is distinct from new.snapshot#>'{gate,id}'
      or new.snapshot->'stageIndex' is distinct from old.snapshot->'stageIndex'
      then raise exception '[STALE_TURN] 请先处理本轮补充指令'; end if;
    for item in select value from jsonb_array_elements(q.items) loop
      if position(item->>'text' in note->>'text')=0 then raise exception '[STALE_TURN] 本轮补充指令已变化'; end if;
    end loop;
  end if;
  delete from private.collab_turn_queue where team_id=old.team_id and session_id=old.id and run_id=q.run_id;
  return new;
end$$;
revoke all on function private.collab_turn_handoff() from public,anon,authenticated;
create trigger collab_turn_handoff before update of snapshot on public.collab_sessions
  for each row execute function private.collab_turn_handoff();
