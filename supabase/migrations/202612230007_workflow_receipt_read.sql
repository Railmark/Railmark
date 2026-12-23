-- Never include private lease fields or let Supabase's default row limit truncate the current chain.
create function public.workflow_current_receipts(p_team_id bigint,p_key text) returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public,pg_temp as $$
declare acc record; run jsonb; s jsonb; ep int; result jsonb;
begin
 select * into acc from private.workflow_resolve_access(p_team_id,p_key,false);
 select body::jsonb->'run' into run from public.workflow_records where team_id=p_team_id and record_key=p_key;
 if run->>'runId' is null or run->>'revision' is null then return '[]'; end if;
 s:=private.workflow_check_signoff(p_team_id,acc.o_req_id,(run->>'revision')::int,run->>'snapshot');
 if not (s->>'ok')::boolean then raise exception '[%] %',s->>'errorCode',s->>'message'; end if;
 perform private.workflow_targets(p_team_id,acc.o_req_id,run->'plan',(run->>'runId')::uuid);
 select count(*) into ep from jsonb_array_elements(run->'log') e where e->>'kind' in ('freeze','reject');
 select jsonb_agg(jsonb_build_object('id',id,'eventKind',event_kind,'teamId',team_id,'recordKey',record_key,'requirementId',requirement_id,
   'runId',run_id,'confirmEventId',confirm_event_id,'signedSourceHash',signed_source_hash,'transportHash',transport_hash,'epoch',epoch,
   'stepId',step_id,'round',round,'actorId',actor_id,'userId',user_id,'handoffRevision',handoff_revision,
   'projectId',project_id,'groupName',group_name,'branch',branch,'artifact',artifact,'digest',digest,'baseCommit',base_commit,'status',status) order by id)
 into result from public.workflow_trusted_receipts where team_id=p_team_id and record_key=p_key and run_id=(run->>'runId')::uuid and
 confirm_event_id=(s->>'confirmEventId')::bigint and signed_source_hash=s->>'signedSourceHash' and (event_kind='freeze' or epoch=ep);
 return coalesce(result,'[]');
end $$;
revoke all on function public.workflow_current_receipts(bigint,text) from public,anon;
grant execute on function public.workflow_current_receipts(bigint,text) to authenticated;
