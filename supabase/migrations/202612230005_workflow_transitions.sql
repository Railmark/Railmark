create or replace function private.workflow_check_protected(p_team_id bigint,p_key text,p_req_id bigint,p_old jsonb,p_new jsonb,
 p_mode text,p_actor_id bigint,p_lease_id uuid default null) returns void language plpgsql set search_path=pg_catalog,public as $$
declare
 before_run jsonb:=p_old->'run'; run jsonb:=p_new->'run'; prev jsonb:=coalesce(p_old->'previous','[]'); archived jsonb:=coalesce(p_new->'previous','[]');
 plan jsonb:=run->'plan'; log jsonb:=run->'log'; oldlog jsonb; n int; i int; cursor_i int; e jsonb; s jsonb; newstep jsonb; k text; slot text;
 r public.workflow_trusted_receipts; a public.team_actors; signoff jsonb; anchor public.workflow_trusted_receipts; effective bigint; expected_round int;
 rev int; target_index int; approvals bigint; scope_epoch int; has_coder boolean; target jsonb; transfer_plan boolean:=false; approver_ok boolean;
begin
 if p_req_id is null then return; end if;
 if p_new#>>'{pending,approvedBy}' is not null and
   ((p_new#>>'{pending,approvedBy}')::bigint<>p_actor_id or (plan->'steps'->((run->>'cursor')::int)->>'approverId')::bigint is distinct from p_actor_id)
 then raise exception '[APPROVER_SPOOF] 审批身份不符'; end if;
 if archived is distinct from prev then
   if before_run is null or archived<>prev||jsonb_build_array(before_run) then raise exception '[RECEIPT_TAMPER] 不允许改写历史'; end if;
   before_run:=null;
 end if;
 if run is null then
   if before_run is not null then raise exception '[RECEIPT_TAMPER] 不可删除当前运行'; end if; return;
 end if;
 if run->>'runId' is null then raise exception '[LEGACY_READ_ONLY] 历史运行只读，请归档并重新开始'; end if;
 r.team_id:=p_team_id; r.record_key:=p_key; r.requirement_id:=p_req_id; r.user_id:=auth.uid(); r.run_id:=(run->>'runId')::uuid; r.lease_id:=p_lease_id;
 if before_run is null then
   if (run->>'cursor')::int<>0 or log<>'[]' or run ? 'revision' then raise exception '[RUN_START_INVALID] 新实例必须从空日志开始'; end if;
   perform private.workflow_check_plan(plan); perform private.workflow_targets(p_team_id,p_req_id,plan);
   insert into private.workflow_instances(run_id,team_id,record_key) values(r.run_id,p_team_id,p_key); return;
 end if;
 if before_run->'runId' is distinct from run->'runId' or before_run->'snapshot' is distinct from run->'snapshot' then raise exception '[RUN_MISMATCH] 实例或快照已变化'; end if;
 perform 1 from private.workflow_instances where run_id=r.run_id and team_id=p_team_id and record_key=p_key for share;
 if not found then
   raise exception '[LEGACY_READ_ONLY] 旧运行未从可信状态机启动'; end if;
 oldlog:=before_run->'log'; n:=jsonb_array_length(oldlog); cursor_i:=(before_run->>'cursor')::int; rev:=(before_run->>'revision')::int;
 if jsonb_array_length(log)<n or exists(select 1 from jsonb_array_elements(oldlog) with ordinality x(val,pos) where log->(pos::int-1) is distinct from val) then raise exception '[RECEIPT_TAMPER] 禁止改写已存日志'; end if;
 if before_run->'plan'<>plan then
   s:=before_run#>'{plan,steps}'->cursor_i; newstep:=plan->'steps'->cursor_i;
   if jsonb_array_length(log)<>n+1 or log->n->>'kind' is distinct from 'transfer' or newstep is null or s is null or
     jsonb_set(before_run->'plan',array['steps',cursor_i::text],newstep)<>plan or
     (s-array['actorId','approverId','targetActors'])<>(newstep-array['actorId','approverId','targetActors']) then raise exception '[PLAN_IMMUTABLE] 已启动计划不能改写'; end if;
   approvals:=(newstep->>'approverId')::bigint;
   if s->'approverId' is distinct from newstep->'approverId' then
     if not private.is_team_admin(p_team_id) or approvals is null or approvals=p_actor_id or (s-'approverId')<>(newstep-'approverId') or
        (plan ? 'pool' and not plan->'pool' @> to_jsonb(approvals)) or
        exists(select 1 from jsonb_array_elements(oldlog) x where x#>>'{step,id}'=s->>'id' and
         ((x#>>'{step,actorId}')::bigint=approvals or exists(select 1 from jsonb_each(x#>'{step,targetActors}') where value=to_jsonb(approvals)))) or
        not exists(select 1 from public.team_actors member join public.team_members m using(team_id,user_id) where member.id=approvals and member.team_id=p_team_id and member.enabled) then raise exception '[APPROVER_MISMATCH] 审批转交无效'; end if;
   else
     if (not private.is_team_admin(p_team_id) and p_actor_id is distinct from (s->>'actorId')::bigint) or not newstep ? 'actorId' or newstep ? 'targetActors' then raise exception '[ACTOR_MISMATCH] 执行转交无权'; end if;
     perform private.workflow_principal(p_team_id,plan,newstep,(newstep->>'actorId')::bigint,p_actor_id,true);
   end if;
   perform private.workflow_check_plan(plan);
   transfer_plan:=true;
 end if;
 if jsonb_array_length(log)=n then
   if run<>before_run then raise exception '[INVALID_TRANSITION] 没有事件不能推进状态'; end if; return;
 end if;
 perform private.workflow_targets(p_team_id,p_req_id,plan,r.run_id);
 if p_mode='leased' and not exists(select 1 from public.workflow_leases l where l.team_id=p_team_id and l.record_key=p_key
   and l.lease_id=p_lease_id and l.owner_user_id=auth.uid() and l.expires_at>clock_timestamp()) then
   raise exception '[LEASE_REQUIRED] 领取时不能提交执行结果，或租约已过期'; end if;
 select count(*)::int into scope_epoch from jsonb_array_elements(oldlog) x where x->>'kind' in ('reject','freeze');
 select exists(select 1 from jsonb_array_elements(plan->'steps') x where x->>'slot'='coder') into has_coder;
 for i in n..jsonb_array_length(log)-1 loop
   e:=log->i; k:=e->>'kind'; s:=before_run#>'{plan,steps}'->cursor_i; slot:=s->>'slot';
   if (e ? 'product')<>(k='edit') or (e ? 'check')<>(k='verify') or ((k in ('edit','verify','proposal','draft')) and p_mode<>'leased') then raise exception '[RECEIPT_FORGERY_BLOCKED] 自动执行需要租约并绑定对应事件'; end if;
   if k in ('draft','error') and s ? 'wave' and e->'step'<>s then
     select x.step into s from jsonb_array_elements(plan->'steps') with ordinality x(step,pos)
      where pos between cursor_i+1 and cursor_i+6 and x.step=e->'step' and x.step->'wave'=s->'wave'
      and x.step->>'slot' in ('sre','sql_review','contract','custom') and not exists(
        select 1 from jsonb_array_elements(plan->'steps') with ordinality y(step,pos) where y.pos between cursor_i+1 and x.pos
          and y.step->'wave' is distinct from s->'wave');
     slot:=s->>'slot';
   end if;
   if k='edit' then
     target:=e#>'{product,target}'; effective:=(s->'targetActors'->>('["project",'||(target->>'projectId')||','||to_json(target->>'group')::text||']'))::bigint;
     if effective is not null then s:=s||jsonb_build_object('actorId',effective); end if;
   end if;
   if s is null or e->'step' is distinct from s or (k<>'freeze' and e->>'text' !~ '[^[:space:]]') or
      (slot='freeze')<>(k='freeze') or (k='edit' and slot<>'coder') or
      (k='verify' and slot<>'tester') or (k='proposal' and slot not in ('clarifier','spec_reviewer','architect','sre','contract','sql_review')) or
      (k='transfer')<>transfer_plan then raise exception '[INVALID_TRANSITION] 事件与当前节点不符'; end if;
   select 1+count(*) into expected_round from jsonb_array_elements(log) with ordinality x(val,pos) where pos<=i and val#>>'{step,id}'=s->>'id' and val->>'kind' in ('pass','reject','proposal');
   if (e->>'round')::int<>expected_round then raise exception '[ROUND_MISMATCH] 轮次不符'; end if;
   r.step_id:=s->>'id'; r.round:=expected_round; r.log_index:=i; r.epoch:=scope_epoch; r.receipt_json:='{}';
   approvals:=(s->>'approverId')::bigint;
   approver_ok:=approvals is not distinct from p_actor_id;
   if k<>'freeze' and (e->>'operatorId')::bigint is distinct from p_actor_id then raise exception '[OPERATOR_SPOOF] 操作人与登录账号不符'; end if;
   if k not in ('freeze','transfer') then
     a:=private.workflow_principal(p_team_id,plan,s,(s->>'actorId')::bigint,p_actor_id,approver_ok);
     if k in ('edit','draft','proposal') and private.workflow_builtin(p_team_id,plan,s) then a.id:=0; a.kind:='bot'; a.trigger_mode:='auto'; end if;
     if (k in ('edit','draft','proposal') and a.kind<>'bot') or (k='proposal' and (approvals is not null or a.trigger_mode<>'auto')) then raise exception '[ACTOR_MISMATCH] 当前节点不可自动执行'; end if;
     r.actor_id:=a.id;
   else r.actor_id:=p_actor_id; end if;
   if k='freeze' or rev is not null then
     if k='freeze' then rev:=(run->>'revision')::int; end if;
     signoff:=private.workflow_check_signoff(p_team_id,p_req_id,rev,run->>'snapshot');
     if not (signoff->>'ok')::boolean then raise exception '[%] %',signoff->>'errorCode',signoff->>'message'; end if;
     if rev is distinct from (signoff->>'handoffRevision')::int then raise exception '[SIGNOFF_REVISION_MISMATCH] 签署版本无效'; end if;
     r.confirm_event_id:=(signoff->>'confirmEventId')::bigint; r.signed_source_hash:=signoff->>'signedSourceHash'; r.transport_hash:=run->>'snapshotHash'; r.handoff_revision:=rev;
     if k<>'freeze' then
       select * into anchor from public.workflow_trusted_receipts x where x.run_id=r.run_id and x.event_kind='freeze' order by x.id desc limit 1;
       if not found or anchor.confirm_event_id<>r.confirm_event_id or anchor.signed_source_hash<>r.signed_source_hash then raise exception '[SIGNOFF_STALE] 确认事件已失效'; end if;
     end if;
   elsif k in ('edit','verify') or slot in ('coder','tester','review') then raise exception '[SIGNOFF_MISSING] 请先确认签署'; end if;
   if k='pass' and approvals is not null then
     if not approver_ok or (e->>'approvedBy')::bigint is distinct from approvals or r.actor_id=approvals then raise exception '[APPROVER_MISMATCH] 请由指定的独立审批人确认'; end if;
     a.id:=r.actor_id; r.actor_id:=p_actor_id; perform private.workflow_emit(r,'approval'); r.actor_id:=a.id;
   elsif e ? 'approvedBy' then raise exception '[APPROVER_SPOOF] 非授权审批'; end if;
   if k='freeze' then
     scope_epoch:=scope_epoch+1; r.epoch:=scope_epoch; r.actor_id:=(signoff->>'signerActorId')::bigint;
     if (e->>'operatorId')::bigint is distinct from r.actor_id then raise exception '[SIGNER_MISMATCH] 不是确认事件签署人'; end if;
     perform private.workflow_emit(r,'freeze');
   elsif k='reject' then
     select pos::int-1 into target_index from jsonb_array_elements(plan->'steps') with ordinality x(step,pos) where step->>'id'=s->>'rejectTo';
     if target_index is null or target_index>=cursor_i or (select count(*) from jsonb_array_elements(log) with ordinality x(val,pos) where pos<=i and val->>'kind'='reject' and val#>>'{step,id}'=s->>'id')>=3 then raise exception '[INVALID_TRANSITION] 无效退回'; end if;
     perform private.workflow_emit(r,'reject'); scope_epoch:=scope_epoch+1; cursor_i:=target_index;
     if not exists(select 1 from jsonb_array_elements(plan->'steps') with ordinality x(step,pos) where pos<=cursor_i and step->>'slot'='freeze') then rev:=null; end if;
   elsif k in ('edit','verify') or (has_coder and slot in ('coder','tester','review') and k='pass') then
     if k='pass' and slot='tester' then
       perform private.workflow_evidence(run->>'snapshot',e->'evidence');
       if exists(select 1 from jsonb_array_elements(log) with ordinality x(val,pos) cross join lateral jsonb_array_elements(val->'findings') f
         where pos<=i and pos>coalesce((select max(y.n) from jsonb_array_elements(log) with ordinality y(v,n) where y.n<=i and (v->>'kind'='freeze' or v->>'kind'='pass' and v#>>'{step,slot}'='coder')),0)
         and f->>'verdict'<>'supported' and trim(coalesce(e->'resolutions'->>(f->>'id'),''))='') then raise exception '[RESOLUTION_MISSING] 缺少反例裁定'; end if;
     end if;
     perform private.workflow_delivery_event(r,e,plan,k);
   end if;
   if k in ('pass','freeze','proposal') then cursor_i:=cursor_i+1; end if;
 end loop;
 if cursor_i<>(run->>'cursor')::int or rev is distinct from (run->>'revision')::int then raise exception '[INVALID_TRANSITION] 游标或签署修订与合法事件不符'; end if;
end $$;
