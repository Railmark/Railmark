alter function public.workflow_execution_authorize(bigint,bigint,text,text,integer,bigint,text,text,uuid,text) set schema private;
revoke all on function private.workflow_execution_authorize(bigint,bigint,text,text,integer,bigint,text,text,uuid,text) from public,anon,authenticated;
create function public.workflow_execution_authorize(p_team_id bigint,p_requirement_id bigint,p_action text,p_snapshot text default null,
 p_handoff_revision integer default null,p_project_id bigint default null,p_group text default null,p_branch text default null,
 p_lease_id uuid default null,p_lease_token text default null,p_step_id text default null,p_run_id uuid default null)
 returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare action text:=lower(trim(p_action)); result jsonb; run jsonb; s jsonb; expected_actor bigint; a public.team_actors; f public.workflow_trusted_receipts;
 denied jsonb:=jsonb_build_object('authorized',false,'serverNow',clock_timestamp()); left_ms bigint; signoff jsonb;
begin
 result:=private.workflow_execution_authorize(p_team_id,p_requirement_id,case when action='recheck' then 'verify' else action end,
  p_snapshot,p_handoff_revision,p_project_id,p_group,p_branch,p_lease_id,p_lease_token);
 if not (result->>'authorized')::boolean then return result; end if;
 if p_project_id is null and (p_group is not null or p_branch is not null) then
   return denied||jsonb_build_object('errorCode','DELIVERY_TARGET_MISMATCH','message','交付上下文不完整'); end if;
 if action in ('clarify','spec_review') and p_snapshot is not null then
   begin
     if private.workflow_order_source(p_snapshot::jsonb) is distinct from private.workflow_order_source(private.split_source(p_team_id,p_requirement_id)) then
       raise data_exception; end if;
   exception when data_exception then
     return denied||jsonb_build_object('errorCode','SNAPSHOT_MISMATCH','message','草稿快照不是当前需求'); end;
 end if;
 signoff:=result->'signoff';
 if jsonb_typeof(signoff)='object' then result:=jsonb_set(result,'{signoff,signedSourceHash}',signoff->'sourceHash'); end if;
 select body::jsonb->'run' into run from public.workflow_records where team_id=p_team_id and record_key=result->>'recordKey';
 if action in ('edit','verify','recheck','commit_result') or run is not null or p_step_id is not null or p_run_id is not null then
   if p_run_id is not null and p_run_id is distinct from (run->>'runId')::uuid then
     return denied||jsonb_build_object('errorCode','RUN_MISMATCH','message','运行实例已变化'); end if;
   s:=run#>'{plan,steps}'->((run->>'cursor')::int);
   if p_step_id is not null and p_step_id is distinct from s->>'id' then
     if action not in ('locate','review') or not coalesce(s ? 'wave',false) then
       return denied||jsonb_build_object('errorCode','STEP_MISMATCH','message','节点已变化'); end if;
     select x.step into s from jsonb_array_elements(run#>'{plan,steps}') with ordinality x(step,pos)
      where pos between (run->>'cursor')::int+1 and (run->>'cursor')::int+6 and x.step->>'id'=p_step_id
       and x.step->'wave'=s->'wave' and x.step->>'slot' in ('sre','sql_review','contract','custom')
       and not exists(select 1 from jsonb_array_elements(run#>'{plan,steps}') with ordinality y(step,pos)
         where y.pos between (run->>'cursor')::int+1 and x.pos and y.step->'wave' is distinct from s->'wave');
   end if;
   if s is null or not run ? 'runId' or (action='edit' and s->>'slot'<>'coder') or (action='verify' and s->>'slot'<>'tester') or
     (action='recheck' and s->>'slot' not in ('tester','review')) or
     (action='commit_result' and s->>'slot' not in ('coder','tester','review')) or
     (action='clarify' and s->>'slot'<>'clarifier') or (action='spec_review' and s->>'slot'<>'spec_reviewer') then
     return denied||jsonb_build_object('errorCode','STEP_MISMATCH','message','当前运行节点不允许此操作'); end if;
   if result->>'phase'='post_signoff' then
     select * into f from public.workflow_trusted_receipts where run_id=(run->>'runId')::uuid and event_kind='freeze' order by id desc limit 1;
     if p_snapshot is null or not found or p_handoff_revision is distinct from f.handoff_revision or
       f.confirm_event_id is distinct from (signoff->>'confirmEventId')::bigint or f.signed_source_hash is distinct from signoff->>'sourceHash' then
       return denied||jsonb_build_object('errorCode','SIGNOFF_STALE','message','未绑定当前运行与签署'); end if;
   end if;
   expected_actor:=coalesce((s->'targetActors'->>('["project",'||p_project_id||','||to_json(p_group)::text||']'))::bigint,(s->>'actorId')::bigint);
   begin
     perform private.workflow_targets(p_team_id,p_requirement_id,run->'plan',(run->>'runId')::uuid);
     a:=private.workflow_principal(p_team_id,run->'plan',s,expected_actor,(result->>'actorId')::bigint,
       (s->>'approverId')::bigint is not distinct from (result->>'actorId')::bigint);
   exception when raise_exception then
     return denied||jsonb_build_object('errorCode',substring(sqlerrm from '^\[([A-Z_]+)\]'),'message','团队成员或交付目标不符合当前授权'); end;
   if expected_actor is null and action<>'recheck' and private.workflow_builtin(p_team_id,run->'plan',s) then a.id:=0; a.kind:='bot'; end if;
   if action='edit' and a.kind<>'bot' then return denied||jsonb_build_object('errorCode','ACTOR_MISMATCH','message','人工节点不能调用自动改码'); end if;
   result:=result||jsonb_build_object('runId',run->'runId','stepId',s->'id','executorActorId',a.id,
     'epoch',(select count(*) from jsonb_array_elements(run->'log') x where x->>'kind' in ('freeze','reject')),
     'round',(select 1+count(*) from jsonb_array_elements(run->'log') x where x#>>'{step,id}'=s->>'id' and x->>'kind' in ('pass','proposal','reject')),
     'executorKind',case when a.id=0 then 'builtin_bot' else a.kind end);
 end if;
 left_ms:=floor(extract(epoch from ((result->>'validUntil')::timestamptz-clock_timestamp()))*1000)::bigint;
 if left_ms<=0 then return denied||jsonb_build_object('errorCode','LEASE_EXPIRED','message','授权已过期'); end if;
 return result||jsonb_build_object('action',action,'serverNow',clock_timestamp(),'validForMs',left_ms);
end $$;
revoke all on function public.workflow_execution_authorize(bigint,bigint,text,text,integer,bigint,text,text,uuid,text,text,uuid) from public,anon;
grant execute on function public.workflow_execution_authorize(bigint,bigint,text,text,integer,bigint,text,text,uuid,text,text,uuid) to authenticated;
