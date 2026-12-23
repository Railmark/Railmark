-- Comparing the final branch alone misses A -> B -> A. Mark the original
-- instance stale at the mutation; restoring the old string cannot revive it.
create function private.workflow_invalidate_delivery() returns trigger language plpgsql security definer
set search_path=public,pg_temp as $$
begin
 if tg_op='UPDATE' and (old.team_id,old.requirement_id,old.project_id,old.group_name,old.branch,old.base_branch,old.push_target)
   is not distinct from (new.team_id,new.requirement_id,new.project_id,new.group_name,new.branch,new.base_branch,new.push_target) then return null; end if;
 if tg_op<>'INSERT' then
   update private.workflow_instances set targets_valid=false where team_id=old.team_id and record_key='req:'||old.requirement_id and targets_valid;
 end if;
 if tg_op<>'DELETE' then
   update private.workflow_instances set targets_valid=false where team_id=new.team_id and record_key='req:'||new.requirement_id and targets_valid;
 end if;
 return null;
end $$;
create trigger workflow_delivery_invalidated after insert or update or delete on public.deliveries
 for each row execute function private.workflow_invalidate_delivery();
create function private.workflow_invalidate_remote() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 update private.workflow_instances i set targets_valid=false from public.deliveries d
 where i.team_id=new.team_id and d.team_id=new.team_id and d.project_id=new.id and i.record_key='req:'||d.requirement_id and i.targets_valid;
 return null;
end $$;
create trigger workflow_remote_invalidated after update of canonical_remote on public.projects for each row
 when (old.canonical_remote is distinct from new.canonical_remote) execute function private.workflow_invalidate_remote();
revoke all on function private.workflow_invalidate_delivery(),private.workflow_invalidate_remote() from public,anon,authenticated;
