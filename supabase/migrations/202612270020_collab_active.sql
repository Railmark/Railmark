-- Existing historical rows, including legacy duplicates, keep their identity.
-- Serialize new activations on the same team, requirement and workflow.
create function private.collab_active_guard()
returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
  flow text := new.snapshot->>'workflowId';
begin
  if flow is null or new.snapshot->>'status' not in ('running','blocked','failed') then
    return new;
  end if;
  if tg_op='UPDATE' and old.snapshot->>'workflowId'=flow
    and old.snapshot->>'status' in ('running','blocked','failed') then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(
    'collab:'||new.team_id||':'||new.requirement_id||':'||flow,0));
  if exists(select 1 from public.collab_sessions s
    where s.team_id=new.team_id and s.requirement_id=new.requirement_id and s.id<>new.id
      and s.snapshot->>'workflowId'=flow and s.snapshot->>'status' in ('running','blocked','failed')) then
    raise exception '[COLLAB_ACTIVE] 此需求和编排已有进行中的协作';
  end if;
  return new;
end$$;

revoke all on function private.collab_active_guard() from public,anon,authenticated;
create trigger collab_active_guard before insert or update of snapshot on public.collab_sessions
for each row execute function private.collab_active_guard();
