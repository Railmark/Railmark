-- Authorize against the previous snapshot before accepting a new lease or write.
-- An invitation grants discussion access only, even when the sender is an administrator.
create function private.collab_session_permission()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
declare
  actor bigint := private.discussion_actor(old.team_id);
  invited boolean; override_allowed boolean;
begin
  if new.lease_actor is null and new.snapshot=old.snapshot then return new; end if;
  select r.invited into invited from private.room_people(old.team_id,old.id,old.snapshot) r
    where r.actor_id=actor and r.human;
  if invited is false or (invited is null and not old.snapshot ? 'creatorActorId') then return new; end if;
  override_allowed := invited is null and old.snapshot#>>'{gate,kind}'='redteam' and
    (private.is_team_admin(old.team_id) or exists(select 1 from requirements
      where team_id=old.team_id and id=old.requirement_id and product_actor_id=actor));
  if override_allowed and (new.snapshot=old.snapshot or
    (new.snapshot->'override' is distinct from old.snapshot->'override' and new.snapshot ? 'override'
      and (new.snapshot - array['revision','updatedAt','messages','gate','stageIndex','status','override'])=
        (old.snapshot - array['revision','updatedAt','messages','gate','stageIndex','status','override'])
      and jsonb_array_length(new.snapshot->'messages')=jsonb_array_length(old.snapshot->'messages')+
        case when new.snapshot#>'{gate,approval}'='true' then 2 else 1 end)) then return new; end if;
  raise exception '[ROOM_DENIED] 仅流程成员可执行协作或修改群名' using errcode='42501';
end$$;
revoke all on function private.collab_session_permission() from public,anon,authenticated;
create trigger collab_session_permission before update of snapshot,lease_actor on public.collab_sessions
  for each row execute function private.collab_session_permission();
create function private.collab_transfer_allowed(t bigint, snapshot jsonb, target bigint)
returns boolean language sql stable set search_path=pg_catalog as $$
  select coalesce((select not r.invited from private.room_people(t,snapshot->>'id',snapshot-'gate') r
    where r.human and r.actor_id=target),not snapshot ? 'creatorActorId')
$$;
revoke all on function private.collab_transfer_allowed(bigint,jsonb,bigint) from public,anon,authenticated;
