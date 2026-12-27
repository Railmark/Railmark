create or replace function private.room_people(t bigint, sid text, snapshot jsonb)
returns table(actor_id bigint, invited boolean, human boolean)
language sql stable set search_path=pg_catalog,public as $$
  with assigned as (
    select (snapshot->>'creatorActorId')::bigint as id
    union select (snapshot#>>'{gate,ownerActorId}')::bigint
    union select (m#>>'{intervention,previousGate,ownerActorId}')::bigint from jsonb_array_elements(snapshot->'messages') m
      where m->'id'=snapshot#>'{gate,id}' and m#>>'{intervention,kind}'='request'
    union select (s->>'actorId')::bigint from jsonb_array_elements(snapshot->'stages') s
    union select (s->>'approverId')::bigint from jsonb_array_elements(snapshot->'stages') s
    union select v::bigint from jsonb_array_elements(snapshot->'stages') s, jsonb_each_text(s->'targetActors') e(k,v)
    union select (m->>'actorId')::bigint from jsonb_array_elements(snapshot->'messages') m
      where not snapshot ? 'creatorActorId' and m->>'type'='human'
    union select (m->>'actorId')::bigint from jsonb_array_elements(snapshot->'comments') m
      where not snapshot ? 'creatorActorId'
  )
  select a.id, not exists(select 1 from assigned where id=a.id), a.kind='human'
  from public.team_actors a
  left join public.team_members m using(team_id,user_id)
  where a.team_id=t and a.enabled and (a.kind='bot' or m.user_id is not null)
    and (exists(select 1 from assigned where id=a.id) or exists(
      select 1 from private.collab_room_members r
      where r.team_id=t and r.session_id=sid and r.actor_id=a.id and r.invited))
$$;
revoke all on function private.room_people(bigint,text,jsonb) from public,anon,authenticated;

-- Temporary experts are room members only. They never become workflow
-- participants and cannot acquire leases, approve, edit or sign a delivery.
alter function public.collab_room(bigint,bigint,text,text,jsonb) rename to collab_room_before_bots;
revoke all on function public.collab_room_before_bots(bigint,bigint,text,text,jsonb) from public,anon,authenticated;
create function public.collab_room(p_team bigint,p_actor bigint,p_session text,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
  s public.collab_sessions; target bigint; me bigint; current_guest boolean;
begin
  if p_action not in ('invite','remove') or not exists(select 1 from team_actors a
    where a.team_id=p_team and a.id::text=p_data->>'actorId' and a.kind='bot') then
    return public.collab_room_before_bots(p_team,p_actor,p_session,p_action,p_data);
  end if;
  perform 1 from teams where id=p_team for share;
  me := private.discussion_actor(p_team);
  if me is null or me is distinct from p_actor or jsonb_typeof(p_data->'actorId') is distinct from 'number'
    or p_data - 'actorId'<>'{}' then raise exception '[ROOM_DENIED] 无权管理临时 Bot' using errcode='42501'; end if;
  target := (p_data->>'actorId')::bigint;
  select * into s from collab_sessions where team_id=p_team and id=p_session;
  if not found then raise exception '[ROOM_NOT_FOUND] 会话不存在'; end if;
  perform private.workflow_resolve_access(p_team,'req:'||s.requirement_id,true);
  insert into collab_room_updates(team_id,session_id) values(p_team,p_session) on conflict do nothing;
  perform 1 from collab_room_updates where team_id=p_team and session_id=p_session for update;
  select * into s from collab_sessions where team_id=p_team and id=p_session;
  if not exists(select 1 from private.room_people(p_team,p_session,s.snapshot) r where r.actor_id=me and r.human and not r.invited)
    or ((s.snapshot->>'creatorActorId')::bigint is distinct from me and not private.is_team_admin(p_team))
    then raise exception '[ROOM_DENIED] 无权管理临时 Bot' using errcode='42501'; end if;
  select invited into current_guest from private.room_people(p_team,p_session,s.snapshot) where actor_id=target;
  if p_action='invite' then
    if current_guest is not null
      or s.snapshot#>>'{workflowSnapshot,allowGuestBots}'='false'
      or not exists(select 1 from team_actors a where a.id=target and a.team_id=p_team and a.kind='bot'
        and a.enabled and a.bot_engine in ('grok','custom')) then raise exception '[INVALID_ACTOR] 当前临时 Bot 不可用'; end if;
    insert into private.collab_room_members(team_id,session_id,actor_id,invited) values(p_team,p_session,target,true)
      on conflict(team_id,session_id,actor_id) do update set invited=true;
  else
    if current_guest is distinct from true then raise exception '[ROOM_DENIED] 仅可移除临时成员'; end if;
    update private.collab_room_members set invited=false where team_id=p_team and session_id=p_session and actor_id=target;
  end if;
  update collab_room_updates set version=version+1 where team_id=p_team and session_id=p_session;
  return private.room_view(p_team,me,p_session,s.snapshot);
end$$;
revoke all on function public.collab_room(bigint,bigint,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.collab_room(bigint,bigint,text,text,jsonb) to authenticated;
