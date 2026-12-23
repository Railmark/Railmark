create function private.workflow_principal(t bigint, plan jsonb, step jsonb, actor bigint, me bigint, approving boolean default false)
returns public.team_actors language plpgsql stable set search_path=pg_catalog,public as $$
declare a public.team_actors; cap text:=step->>'capability';
begin
 select * into a from public.team_actors where team_id=t and id=coalesce(actor,me) and enabled;
 if not found or (plan ? 'pool' and actor is null) or (a.kind='human' and not exists(select 1 from public.team_members where team_id=t and user_id=a.user_id)) or
   (plan ? 'pool' and not (plan->'pool' @> to_jsonb(a.id))) or
   (a.kind='human' and a.id<>me and not approving) or (step->>'slot'='review' and a.kind<>'human') then
   raise exception '[ACTOR_MISMATCH] 当前节点执行人或实际成员身份不符'; end if;
 if cap is not null and not (cap=any(a.jobs) or cap in (a.bot_role,coalesce(a.bot_config->>'roleLabel',''),coalesce(a.bot_config->>'slotKey',''))
    or coalesce(a.bot_config->'builtinSkillIds','[]') ? cap or exists(select 1 from jsonb_array_elements(a.bot_config->'customSkills') x where x->>'name'=cap)) then
   raise exception '[ACTOR_MISMATCH] 成员能力不符合节点'; end if;
 return a;
end $$;
-- A built-in slot has no team actor row. ID 0 is reserved, never the human
-- caller. Unassigned manual passes instead retain their real human actor.
create function private.workflow_builtin(t bigint,plan jsonb,s jsonb) returns boolean language sql stable set search_path=pg_catalog,public as $$
 select not (s ? 'actorId' or s ? 'capability' or plan ? 'pool') and s->>'slot' not in ('custom','review','freeze')
 and not exists(select 1 from public.team_actors a where a.team_id=t and a.kind='bot' and a.bot_config->>'slotKey'=s->>'slot')
$$;
revoke all on function private.workflow_builtin(bigint,jsonb,jsonb) from public,anon,authenticated;
create function private.workflow_targets(t bigint,r bigint,plan jsonb,instance uuid default null) returns void language plpgsql stable set search_path=pg_catalog,public as $$
begin
 if jsonb_typeof(plan->'workflow')='number' and not exists(select 1 from public.team_workflows w
   where w.team_id=t and w.id=(plan->>'workflow')::bigint and w.enabled) then
   raise exception '[WORKFLOW_REVOKED] 工作流不存在或已停用'; end if;
 if not exists(select 1 from jsonb_array_elements(plan->'steps') s where s->>'slot'='coder') then return; end if;
 if instance is not null and not exists(select 1 from private.workflow_instances where run_id=instance and targets_valid) then
   raise exception '[DELIVERY_TARGET_MISMATCH] 绑定已变更，请重新开始'; end if;
 if exists(select 1 from (select (x->>'projectId')::bigint p,x->>'group' g,x->>'branch' b from jsonb_array_elements(plan->'targets') x) expected
   full join (select project_id p,group_name g,branch b from public.deliveries where team_id=t and requirement_id=r) live using(p,g,b)
   where expected.p is null or live.p is null) or exists(select 1 from jsonb_array_elements(plan->'targets') x group by x->>'projectId',x->>'group' having count(*)>1) then
   raise exception '[DELIVERY_TARGET_MISMATCH] 项目、分组或分支发生变化'; end if;
end $$;
create function private.workflow_check_plan(plan jsonb) returns void language plpgsql immutable set search_path=pg_catalog as $$
declare f int; c int; q int; v int; s jsonb; other jsonb; ids jsonb;
begin
 select max(n) filter(where x->>'slot'='freeze'),max(n) filter(where x->>'slot'='coder'),
        max(n) filter(where x->>'slot'='tester'),max(n) filter(where x->>'slot'='review') into f,c,q,v
 from jsonb_array_elements(plan->'steps') with ordinality a(x,n);
 if f is null or (c is not null and (q is null or v is null or not (f<c and c<q and q<v))) or
   exists(select 1 from jsonb_array_elements(plan->'steps') x group by x->>'id' having count(*)>1) or
   exists(select 1 from jsonb_array_elements(plan->'steps') x where x->>'slot' in ('coder','review','freeze') group by x->>'slot' having count(*)>1) or
   (plan->>'workflow' in ('signed','light','full') and c is null) then raise exception '[INVALID_PLAN] 缺少有序的签署、研发、测试及验收节点'; end if;
 for s in select value from jsonb_array_elements(plan->'steps') loop
   ids:=jsonb_build_array(s->'actorId',s->'approverId')||(select coalesce(jsonb_agg(value),'[]') from jsonb_each(s->'targetActors'));
   if s ? 'approverId' and (s->'actorId'=s->'approverId' or exists(select 1 from jsonb_each(s->'targetActors') where value=s->'approverId')) then
     raise exception '[APPROVER_MISMATCH] 审批人与执行人不可相同'; end if;
   for other in select value from jsonb_array_elements(plan->'steps') where
     (s->>'slot'='coder' and value->>'slot'='tester') or (s->>'slot'='clarifier' and value->>'slot'='spec_reviewer') loop
     if (other ? 'actorId' and ids @> (other->'actorId')) or (other ? 'approverId' and ids @> (other->'approverId')) then
       raise exception '[ACTOR_SEPARATION] 职责分离冲突'; end if;
   end loop;
 end loop;
end $$;
create function private.workflow_reference(s text) returns boolean language sql immutable set search_path=pg_catalog as $$
 select coalesce(s ~* '(https?://[^[:space:]]+|\m(PR|MR|commit|提交|工单)\s*[#:：]?\s*([0-9]+|[a-f0-9]{7,64})\M|\m[0-9a-f]{40}\M)',false)
$$;
create function private.workflow_evidence(snapshot text,e jsonb) returns void language plpgsql immutable set search_path=pg_catalog as $$
declare clause text; total int:=0;
begin
 for clause in select coalesce(src->>'id'||'-','')||'AC'||num from
   jsonb_array_elements(jsonb_build_array(snapshot::jsonb)||(snapshot::jsonb->'children')) src
   cross join lateral (select row_number() over(order by n) num from regexp_split_to_table(src->>'acceptance',E'\n') with ordinality x(line,n) where line ~ '[^[:space:]]') ac loop
   total:=total+1;
   if coalesce(e->>clause,'') !~ '[^[:space:]]' then raise exception '[EVIDENCE_MISSING] 缺少实测条款依据'; end if;
 end loop;
 if total=0 then raise exception '[EVIDENCE_MISSING] 缺少验收条款'; end if;
end $$;
create function private.workflow_emit(r public.workflow_trusted_receipts,k text) returns void language sql volatile set search_path=pg_catalog,public as $$
 insert into public.workflow_trusted_receipts(team_id,record_key,requirement_id,event_kind,step_id,round,actor_id,user_id,
 run_id,confirm_event_id,handoff_revision,signed_source_hash,transport_hash,epoch,log_index,project_id,group_name,branch,
 artifact,digest,base_commit,status,lease_id,receipt_json)
 values(r.team_id,r.record_key,r.requirement_id,k,r.step_id,r.round,r.actor_id,r.user_id,r.run_id,r.confirm_event_id,
 r.handoff_revision,r.signed_source_hash,r.transport_hash,r.epoch,r.log_index,r.project_id,r.group_name,r.branch,
 r.artifact,r.digest,r.base_commit,r.status,r.lease_id,coalesce(r.receipt_json,'{}'))
$$;
revoke all on function private.workflow_principal(bigint,jsonb,jsonb,bigint,bigint,boolean),private.workflow_targets(bigint,bigint,jsonb,uuid),
 private.workflow_check_plan(jsonb),private.workflow_reference(text),private.workflow_evidence(text,jsonb),private.workflow_emit(public.workflow_trusted_receipts,text) from public,anon,authenticated;
