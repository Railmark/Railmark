-- Legacy edit requests echo the frozen owner. Only that exact stale ID can be cleared.
alter function private.version_command(bigint,jsonb) rename to version_command_base;
create function private.version_command(t bigint,c jsonb) returns bigint
language plpgsql set search_path=pg_catalog,public as $$
declare oid bigint := (c#>>'{version,ownerId}')::bigint;
begin
 if c#>>'{version,state}'='open' and oid>0 and not private.valid_actor(t,oid)
 and exists(select 1 from versions where team_id=t and id=(c#>>'{version,id}')::bigint
   and state='released' and owner_id=oid) then
   c:=jsonb_set(c,'{version,ownerId}','0');
 end if;
 return private.version_command_base(t,c);
end $$;

create function private.reopen_owner() returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
 if new.owner_id is not null and not private.valid_actor(new.team_id,new.owner_id) then
  if new.owner_id is distinct from old.owner_id then raise exception '版本负责人不可用'; end if;
  new.owner_id:=null;
 end if;
 return new;
end $$;
create trigger reopen_owner before update of state on versions
 for each row when (old.state='released' and new.state='open') execute function private.reopen_owner();
revoke all on function private.version_command(bigint,jsonb),private.reopen_owner() from public;
