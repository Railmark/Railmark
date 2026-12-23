-- Keep checks, CAS and receipt insertion in one transaction. The draft RPC
-- may start an empty run and store editor fields, never append attestations.
alter function public.workflow_draft_save(bigint,text,bigint,text) set schema private;
revoke all on function private.workflow_draft_save(bigint,text,bigint,text) from public,anon,authenticated;
create function public.workflow_draft_save(p_team_id bigint,p_key text,p_expected bigint,p_body text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare acc record; before_run jsonb; result jsonb; after_run jsonb;
begin
 select * into acc from private.workflow_resolve_access(p_team_id,p_key,true);
 if acc.o_req_id is not null and p_expected>0 then
   select body::jsonb->'run' into before_run from public.workflow_records where team_id=p_team_id and record_key=p_key for update;
 end if;
 result:=private.workflow_draft_save(p_team_id,p_key,p_expected,p_body);
 if acc.o_req_id is not null then
   after_run:=p_body::jsonb->'run';
   if jsonb_array_length(after_run->'log')>0 and after_run->'log' is distinct from before_run->'log' then
     raise exception '[TRANSITION_REQUIRED] 草稿保存不能追加运行事件'; end if;
 end if;
 return result;
end $$;
create function public.workflow_transition(p_team_id bigint,p_key text,p_expected bigint,p_body text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare acc record; before_run jsonb; result jsonb; after_run jsonb;
begin
 select * into acc from private.workflow_resolve_access(p_team_id,p_key,true);
 if p_expected is null or p_expected<=0 then raise exception '[CAS_INVALID] 节点操作必须引用已保存的运行'; end if;
 select body::jsonb->'run' into before_run from public.workflow_records where team_id=p_team_id and record_key=p_key for update;
 result:=private.workflow_draft_save(p_team_id,p_key,p_expected,p_body);
 after_run:=p_body::jsonb->'run';
 if acc.o_req_id is null or before_run->>'runId' is null or before_run->>'runId' is distinct from after_run->>'runId'
    or jsonb_array_length(after_run->'log')<>jsonb_array_length(before_run->'log')+1 then
   raise exception '[INVALID_TRANSITION] 人工节点操作必须追加一个事件'; end if;
 return result;
end $$;
revoke all on function public.workflow_draft_save(bigint,text,bigint,text),public.workflow_transition(bigint,text,bigint,text) from public,anon;
grant execute on function public.workflow_draft_save(bigint,text,bigint,text),public.workflow_transition(bigint,text,bigint,text) to authenticated;
