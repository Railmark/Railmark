-- Protect a delayed confirmation even when the parent changed in another client.
-- State-only edits (including reopening the issue) remain available.
create function private.guard_frozen_body() returns trigger
language plpgsql set search_path=pg_catalog, public, pg_temp as $$
declare parent_state text; parent_version bigint;
begin
  if tg_op = 'UPDATE' then
    if (old.background,old.implementation,old.scope,old.acceptance,old.body_document)
      is not distinct from (new.background,new.implementation,new.scope,new.acceptance,new.body_document)
      then return new; end if;
    if old.state='canceled' then raise exception '需求已取消'; end if;
    perform private.check_open(old.team_id, old.version_id);
  end if;
  if new.parent_id is not null then
    select state,version_id into strict parent_state,parent_version from requirements
      where team_id=new.team_id and id=new.parent_id for update;
    if parent_state='canceled' then raise exception '父需求已取消'; end if;
    perform private.check_open(new.team_id,parent_version);
  end if;
  return new;
end $$;
revoke all on function private.guard_frozen_body() from public, anon, authenticated;
create trigger guard_frozen_body before insert or update of background,implementation,scope,acceptance,body_document
on public.requirements for each row execute function private.guard_frozen_body();
