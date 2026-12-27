-- Both stored and incoming entries are compared at write time. Older entries
-- omit the fingerprint on both sides, so their signatures still match.
create or replace function private.workflow_entry_sig(e jsonb) returns jsonb
language sql immutable set search_path = pg_catalog as $$
  select jsonb_build_array(e->>'kind', e#>>'{step,id}', e#>>'{step,slot}', e->>'round', e->>'operatorId', e->>'approvedBy',
    e#>>'{product,target,projectId}', e#>>'{product,target,group}', e#>>'{product,target,branch}',
    e#>>'{product,result,artifact}', e#>>'{product,result,digest}', e#>>'{product,result,baseCommit}',
    e#>>'{check,artifact}', e#>>'{check,digest}', e#>>'{check,base}', e#>>'{check,status}',
    e->>'collabInputHash', e->'collabApproval', e#>'{step,approverId}');
$$;

-- An approval recorded in a collaboration is referenced, never impersonated.
-- The delivery operator must hold the live session lease. The immutable ledger
-- owns the identity of the approving human and the exact approved summary.
create function private.workflow_collab_approval(t bigint, req bigint, operator bigint, run jsonb, entry jsonb)
returns void language plpgsql set search_path = pg_catalog, public as $$
declare
  body jsonb; node jsonb; pos int; summary jsonb; decision jsonb;
  source_pos int; decision_pos int; ref jsonb := entry->'collabApproval';
begin
  select snapshot into body from public.collab_sessions where team_id=t and requirement_id=req
    and id=run->>'collabSessionId' and lease_actor=operator and lease_expires>clock_timestamp();
  if body is null or not body ? 'workflowSnapshot' or body->>'status' is distinct from 'running'
    or body->'workflowId' is distinct from run#>'{plan,workflow}'
    or body->'stages'->((body->>'stageIndex')::int)->>'slot' not in ('coder','tester')
    or jsonb_typeof(ref) is distinct from 'object' or ref - array['summaryId','decisionId'] <> '{}'
    or coalesce(ref->>'summaryId','')='' or coalesce(ref->>'decisionId','')='' then
    raise exception '[APPROVER_MISMATCH] 协作会话或审批引用无效' using errcode='42501';
  end if;
  select v,n-1 into node,pos from jsonb_array_elements(body->'stages') with ordinality s(v,n)
    where v->'id'=entry#>'{step,id}';
  if node is null or pos >= (body->>'stageIndex')::int or not node ? 'approverId'
    or node->'approverId' is distinct from entry#>'{step,approverId}'
    or node->'actorId' is distinct from entry#>'{step,actorId}'
    or node->'slot' is distinct from entry#>'{step,slot}'
    or not exists(select 1 from team_actors where team_id=t and enabled and kind='human' and id::text=node->>'approverId')
    or not exists(select 1 from jsonb_array_elements(run#>'{plan,steps}') s where s=entry->'step') then
    raise exception '[APPROVER_MISMATCH] 协作节点或审批人不匹配' using errcode='42501';
  end if;
  select m,n into summary,source_pos from jsonb_array_elements(body->'messages') with ordinality x(m,n)
    where m->>'stageIndex'=pos::text and m->>'type'='summary' and m->'actorId'=node->'actorId'
      and not m ?| array['consultationId','commentIndex'] order by n desc limit 1;
  select m,n into decision,decision_pos from jsonb_array_elements(body->'messages') with ordinality x(m,n)
    where m->>'stageIndex'=pos::text and m->>'type'='human' and m->'approvedNodeId'=node->'id'
      and not m ?| array['consultationId','returnTo'] order by n desc limit 1;
  if summary->'id' is distinct from ref->'summaryId' or decision->'id' is distinct from ref->'decisionId'
    or decision->'actorId' is distinct from node->'approverId' or decision_pos<=source_pos
    or exists(select 1 from jsonb_array_elements(body->'messages') with ordinality x(m,n)
      where n>source_pos and (m->>'returnTo')::int<=pos)
    or exists(select 1 from jsonb_array_elements(run->'log') e
      where e->'collabApproval'=ref group by e->'collabApproval' having count(*)>1) then
    raise exception '[APPROVER_MISMATCH] 审批记录已失效或与最新产物不符' using errcode='42501';
  end if;
end$$;
revoke all on function private.workflow_collab_approval(bigint,bigint,bigint,jsonb,jsonb) from public,anon,authenticated;

create or replace function private.workflow_record_events(
  p_team_id bigint, p_key text, p_req_id bigint, p_old jsonb, p_new jsonb, p_mode text, p_actor_id bigint, p_lease_id uuid default null
) returns void language plpgsql set search_path = pg_catalog, public as $$
declare
  v_or jsonb := p_old->'run'; v_nr jsonb := p_new->'run';
  v_ol jsonb := coalesce(v_or->'log', '[]'::jsonb); v_nl jsonb := coalesce(v_nr->'log', '[]'::jsonb);
  v_op jsonb := coalesce(p_old->'previous', '[]'::jsonb); v_np jsonb := coalesce(p_new->'previous', '[]'::jsonb);
  v_olen int := case when jsonb_typeof(v_ol) = 'array' then jsonb_array_length(v_ol) else 0 end;
  v_nlen int := case when jsonb_typeof(v_nl) = 'array' then jsonb_array_length(v_nl) else 0 end;
  v_same bool := v_or is not null and v_nr is not null and (v_or->>'runId') is not null and (v_or->>'runId') = (v_nr->>'runId');
  v_start int := 0; v_i int; v_ep int := 0; v_e jsonb; v_k text; v_slot text; v_s jsonb; v_p jsonb; v_c jsonb; v_t jsonb; v_ts jsonb;
  v_r public.workflow_trusted_receipts; v_prev public.workflow_trusted_receipts;
begin
  if p_req_id is null then return; end if;
  if p_new#>>'{pending,approvedBy}' is not null and (p_new#>>'{pending,approvedBy}')::bigint is distinct from p_actor_id then raise exception '[APPROVER_SPOOF] 审批人身份与当前认证账号不符' using errcode = '42501'; end if;
  if v_np is distinct from v_op then
    if jsonb_array_length(v_np) < jsonb_array_length(v_op) or jsonb_array_length(v_np) > jsonb_array_length(v_op) + 1
       or exists (select 1 from jsonb_array_elements(v_op) with ordinality x(val, pos)
         where ((v_np->(pos::int - 1))->>'runId', (v_np->(pos::int - 1))->>'snapshotHash', (v_np->(pos::int - 1))->>'revision') is distinct from (val->>'runId', val->>'snapshotHash', val->>'revision')) then
      raise exception '[RECEIPT_TAMPER] 历史运行记录不可删除或篡改';
    end if;
    if jsonb_array_length(v_np) = jsonb_array_length(v_op) + 1 then
      if v_or is null or (v_np->jsonb_array_length(v_op))->>'runId' is distinct from v_or->>'runId' then raise exception '[RECEIPT_TAMPER] 归档运行记录与当前记录不匹配'; end if;
      v_same := false;
    end if;
  end if;
  if v_same and v_or ? 'collabSessionId' and v_nr->'collabSessionId' is distinct from v_or->'collabSessionId' then
    raise exception '[RECEIPT_TAMPER] 不可改写交付会话';
  end if;
  if v_same then
    if v_nlen < v_olen or exists (select 1 from jsonb_array_elements(v_ol) with ordinality x(val, pos)
       where (val->>'kind' in ('freeze','edit','verify','pass','reject') or val ? 'check' or val ? 'product' or val ? 'approvedBy')
         and private.workflow_entry_sig(v_nl->(pos::int - 1)) is distinct from private.workflow_entry_sig(val)) then
      raise exception '[RECEIPT_TAMPER] 已确认的关键事件或回执不可覆盖';
    end if;
    v_start := v_olen; select count(*)::int into v_ep from jsonb_array_elements(v_ol) x where x->>'kind' in ('freeze', 'reject');
  end if;
  if jsonb_typeof(v_nr) is distinct from 'object' or v_nlen <= v_start then return; end if;
  v_r.team_id := p_team_id; v_r.record_key := p_key; v_r.requirement_id := p_req_id; v_r.user_id := auth.uid();
  v_r.lease_id := p_lease_id; v_r.handoff_revision := nullif(v_nr->>'revision', '')::int; v_r.transport_hash := private.workflow_hash(coalesce(v_nr->>'snapshot', ''));
  begin v_r.run_id := (v_nr->>'runId')::uuid; exception when others then v_r.run_id := null; end;

  for v_i in v_start..(v_nlen - 1) loop
    v_e := v_nl->v_i; v_k := coalesce(v_e->>'kind', ''); v_slot := coalesce(v_e#>>'{step,slot}', '');
    v_r.step_id := coalesce(v_e#>>'{step,id}', nullif(v_slot, ''), 'step'); v_r.round := greatest(coalesce((v_e->>'round')::int, 1), 1); v_r.actor_id := p_actor_id;
    v_r.project_id := null; v_r.group_name := null; v_r.branch := null; v_r.artifact := null; v_r.digest := null; v_r.base_commit := null; v_r.status := null;
    if v_k <> 'freeze' and v_e ? 'operatorId' and jsonb_typeof(v_e->'operatorId') <> 'null' and (v_e->>'operatorId')::bigint is distinct from p_actor_id then raise exception '[OPERATOR_SPOOF] 操作人身份与当前认证账号不符' using errcode = '42501'; end if;
    if v_e ? 'collabApproval' then
      if p_mode <> 'leased' or v_k <> 'pass' or v_e ? 'approvedBy' or v_e->>'operatorId' is distinct from p_actor_id::text then
        raise exception '[APPROVER_MISMATCH] 无效的协作审批回放' using errcode = '42501';
      end if;
      perform private.workflow_collab_approval(p_team_id, p_req_id, p_actor_id, v_nr, v_e);
    end if;
    if v_e ? 'approvedBy' and jsonb_typeof(v_e->'approvedBy') <> 'null' then
      if (v_e->>'approvedBy')::bigint is distinct from p_actor_id then raise exception '[APPROVER_SPOOF] 审批人身份与当前认证账号不符' using errcode = '42501'; end if;
      if v_e#>>'{step,approverId}' is not null and (v_e#>>'{step,approverId}')::bigint is distinct from p_actor_id then raise exception '[APPROVER_MISMATCH] 仅指定审批人可确认此节点' using errcode = '42501'; end if;
    elsif v_k = 'pass' and not v_e ? 'collabApproval' and v_e#>>'{step,approverId}' is not null and (v_e#>>'{step,approverId}')::bigint is distinct from p_actor_id then raise exception '[APPROVER_MISMATCH] 仅指定审批人可确认此节点' using errcode = '42501'; end if;
    if (v_k in ('freeze','edit','verify') or (v_k = 'pass' and v_slot in ('coder','tester','review'))) and (v_r.handoff_revision is not null or v_k in ('freeze','edit','verify')) then
      v_s := private.workflow_check_signoff(p_team_id, p_req_id, v_r.handoff_revision, v_nr->>'snapshot');
      if not coalesce((v_s->>'ok')::bool, false) then raise exception '[%] %', v_s->>'errorCode', v_s->>'message'; end if;
      v_r.confirm_event_id := (v_s->>'confirmEventId')::bigint; v_r.signed_source_hash := v_s->>'signedSourceHash';
    end if;
    v_r.epoch := v_ep;
    if v_e ? 'approvedBy' and jsonb_typeof(v_e->'approvedBy') <> 'null' then perform private.workflow_emit(v_r, 'approval'); end if;
    if v_k = 'freeze' then
      v_ep := v_ep + 1; v_r.epoch := v_ep; v_r.actor_id := (v_s->>'signerActorId')::bigint;
      if v_e ? 'operatorId' and (v_e->>'operatorId')::bigint is distinct from v_r.actor_id then raise exception '[SIGNER_MISMATCH] 不是确认事件签署人' using errcode = '42501'; end if;
      perform private.workflow_emit(v_r, 'freeze');
    elsif v_k = 'reject' then perform private.workflow_emit(v_r, 'reject'); v_ep := v_ep + 1;
    elsif v_k = 'edit' or (v_e ? 'product' and jsonb_typeof(v_e->'product') = 'object') then
      if p_mode <> 'leased' then raise exception '[RECEIPT_FORGERY_BLOCKED] 普通草稿写入不能伪造研发交付产物' using errcode = '42501'; end if;
      v_p := v_e->'product';
      if jsonb_typeof(v_p) is distinct from 'object' or not exists (select 1 from public.deliveries d where d.team_id = p_team_id and d.requirement_id = p_req_id
        and ((v_p#>>'{target,projectId}') is null or d.project_id = (v_p#>>'{target,projectId}')::bigint)
        and d.group_name = v_p#>>'{target,group}' and d.branch = v_p#>>'{target,branch}') then raise exception '[DELIVERY_TARGET_MISMATCH] 交付产物与需求绑定目标不匹配'; end if;
      v_r.project_id := (v_p#>>'{target,projectId}')::bigint; v_r.group_name := v_p#>>'{target,group}'; v_r.branch := v_p#>>'{target,branch}';
      v_r.artifact := v_p#>>'{result,artifact}'; v_r.digest := v_p#>>'{result,digest}'; v_r.base_commit := v_p#>>'{result,baseCommit}';
      perform private.workflow_emit(v_r, 'delivery_product');
    elsif v_k = 'verify' or (v_e ? 'check' and jsonb_typeof(v_e->'check') = 'object') then
      if p_mode <> 'leased' then raise exception '[RECEIPT_FORGERY_BLOCKED] 普通草稿写入不能伪造独立验证回执' using errcode = '42501'; end if;
      v_c := v_e->'check';
      if jsonb_typeof(v_c) is distinct from 'object' or coalesce(v_c->>'report', '') !~ '[^[:space:]]' then raise exception '[INVALID_CHECK] 验证回执结构无效或报告为空'; end if;
      select * into v_prev from public.workflow_trusted_receipts r where r.team_id = p_team_id and r.record_key = p_key and r.event_kind = 'delivery_product'
        and r.run_id is not distinct from v_r.run_id and r.epoch = v_ep and r.artifact = v_c->>'artifact' and r.digest = v_c->>'digest' and r.base_commit = v_c->>'base' order by r.id desc limit 1;
      if not found then raise exception '[RECEIPT_MISMATCH] 验证回执未匹配到当前交付产物'; end if;
      if v_c->>'status' <> 'failed' and exists (select 1 from public.workflow_trusted_receipts r where r.team_id = p_team_id and r.record_key = p_key
        and r.run_id is not distinct from v_r.run_id and r.event_kind = 'verify_receipt' and r.digest = v_prev.digest and r.project_id is not distinct from v_prev.project_id and r.status = 'failed') then raise exception '[RECEIPT_DOWNGRADE] 失败验证回执不能被降级'; end if;
      v_r.project_id := v_prev.project_id; v_r.group_name := v_prev.group_name; v_r.branch := v_prev.branch; v_r.artifact := v_prev.artifact; v_r.digest := v_prev.digest; v_r.base_commit := v_prev.base_commit; v_r.status := v_c->>'status';
      perform private.workflow_emit(v_r, 'verify_receipt');
    elsif v_k = 'pass' and v_slot = 'coder' then
      v_ts := coalesce(v_nr#>'{plan,targets}', '[]'::jsonb);
      if jsonb_typeof(v_ts) is distinct from 'array' or jsonb_array_length(v_ts) = 0 then v_ts := '[{}]'::jsonb; end if;
      for v_t in select value from jsonb_array_elements(v_ts) loop
        select * into v_prev from public.workflow_trusted_receipts r where r.team_id = p_team_id and r.record_key = p_key and r.run_id is not distinct from v_r.run_id
          and r.event_kind = 'delivery_product' and r.project_id is not distinct from (v_t->>'projectId')::bigint and r.group_name is not distinct from (v_t->>'group') and r.branch is not distinct from (v_t->>'branch') order by r.id desc limit 1;
        if found and v_prev.epoch = v_ep then continue;
        elsif found and v_prev.epoch < v_ep then
          if exists (select 1 from public.workflow_trusted_receipts r where r.team_id = p_team_id and r.record_key = p_key and r.run_id is not distinct from v_r.run_id
            and r.project_id is not distinct from v_prev.project_id and r.group_name is not distinct from v_prev.group_name and r.digest = v_prev.digest and r.status = 'failed') then raise exception '[RECEIPT_DOWNGRADE] 失败的交付必须修复后重新提交'; end if;
          v_prev.epoch := v_ep; v_prev.step_id := v_r.step_id; v_prev.round := v_r.round; v_prev.user_id := v_r.user_id; v_prev.lease_id := p_lease_id;
          perform private.workflow_emit(v_prev, 'delivery_product');
        else v_r.project_id := (v_t->>'projectId')::bigint; v_r.group_name := v_t->>'group'; v_r.branch := v_t->>'branch'; perform private.workflow_emit(v_r, 'manual_delivery'); end if;
      end loop;
    elsif v_k = 'pass' and v_slot in ('tester', 'review') then perform private.workflow_emit(v_r, case when v_slot = 'tester' then 'tester_pass' else 'review_decision' end);
    end if;
  end loop;
end;
$$;
