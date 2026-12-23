-- Railmark 1.0.0 Slim Cloud Workflow RPCs: CAS draft/transition, 90s mutex lease, and receipt recording.

create or replace function private.workflow_verify_lease(p_rec public.workflow_records, p_lease_id uuid, p_lease_token text)
returns void language plpgsql set search_path = pg_catalog, public as $$
begin
  if p_lease_id is null or coalesce(p_lease_token, '') = '' or char_length(p_lease_token) < 32 then raise exception '[LEASE_CREDENTIAL_INVALID] 缺少有效租约凭据' using errcode = '42501'; end if;
  if p_rec.lease_id is null then raise exception '[LEASE_NOT_FOUND] 任务执行租约不存在或已释放'; end if;
  if p_rec.lease_expires_at is null or p_rec.lease_expires_at <= clock_timestamp() then raise exception '[LEASE_EXPIRED] 任务执行权已过期，请重新打开需求'; end if;
  if p_rec.lease_user_id is distinct from auth.uid() then raise exception '[LEASE_OWNER_MISMATCH] 不能操作其他账号持有的任务租约' using errcode = '42501'; end if;
  if p_rec.lease_id is distinct from p_lease_id or not private.workflow_const_eq(p_rec.lease_token_hash, private.workflow_hash(p_lease_token)) then raise exception '[LEASE_CREDENTIAL_INVALID] 租约实例或凭据不匹配' using errcode = '42501'; end if;
end;
$$;

create or replace function private.workflow_entry_sig(e jsonb) returns jsonb language sql immutable set search_path = pg_catalog as $$
  select jsonb_build_array(e->>'kind', e#>>'{step,id}', e#>>'{step,slot}', e->>'round', e->>'operatorId', e->>'approvedBy',
    e#>>'{product,target,projectId}', e#>>'{product,target,group}', e#>>'{product,target,branch}',
    e#>>'{product,result,artifact}', e#>>'{product,result,digest}', e#>>'{product,result,baseCommit}',
    e#>>'{check,artifact}', e#>>'{check,digest}', e#>>'{check,base}', e#>>'{check,status}');
$$;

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
    if v_e ? 'approvedBy' and jsonb_typeof(v_e->'approvedBy') <> 'null' then
      if (v_e->>'approvedBy')::bigint is distinct from p_actor_id then raise exception '[APPROVER_SPOOF] 审批人身份与当前认证账号不符' using errcode = '42501'; end if;
      if v_e#>>'{step,approverId}' is not null and (v_e#>>'{step,approverId}')::bigint is distinct from p_actor_id then raise exception '[APPROVER_MISMATCH] 仅指定审批人可确认此节点' using errcode = '42501'; end if;
    elsif v_k = 'pass' and v_e#>>'{step,approverId}' is not null and (v_e#>>'{step,approverId}')::bigint is distinct from p_actor_id then raise exception '[APPROVER_MISMATCH] 仅指定审批人可确认此节点' using errcode = '42501'; end if;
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

create or replace function private.workflow_cas_write(
  p_team_id bigint, p_key text, p_req_id bigint, p_expected bigint, p_body text,
  p_lid uuid default null, p_thash text default null, p_actor bigint default null, p_jid text default null, p_exp timestamptz default null
) returns jsonb language plpgsql set search_path = pg_catalog, public as $$
declare v_old public.workflow_records; v_rows int; v_old_json jsonb := null;
begin
  if coalesce(p_expected, -1) < 0 then raise exception '[CAS_INVALID] expected 修订必须 >= 0'; end if;
  if p_expected = 0 then
    insert into public.workflow_records(team_id, record_key, requirement_id, revision, schema_version, body, lease_id, lease_token_hash, lease_user_id, lease_actor_id, lease_job_id, lease_expires_at, updated_at)
    values (p_team_id, p_key, p_req_id, 1, 1, p_body, p_lid, p_thash, case when p_lid is not null then auth.uid() else null end, p_actor, p_jid, p_exp, clock_timestamp())
    on conflict (team_id, record_key) do nothing;
    get diagnostics v_rows = row_count; if v_rows <> 1 then raise exception '[CAS_CONFLICT] 其他窗口已修改编排，请重新打开需求'; end if;
    return null;
  end if;
  select * into v_old from public.workflow_records where team_id = p_team_id and record_key = p_key for update;
  if not found or v_old.revision <> p_expected then raise exception '[CAS_CONFLICT] 其他窗口已修改编排，请重新打开需求'; end if;
  if v_old.lease_expires_at is not null and v_old.lease_expires_at > clock_timestamp() then raise exception '[LEASE_ACTIVE] 其他窗口正在执行此任务'; end if;
  begin v_old_json := v_old.body::jsonb; exception when others then v_old_json := null; end;
  update public.workflow_records set body = p_body, revision = revision + 1, schema_version = 1, updated_at = clock_timestamp(),
    lease_id = coalesce(p_lid, lease_id), lease_token_hash = coalesce(p_thash, lease_token_hash),
    lease_user_id = case when p_lid is not null then auth.uid() else lease_user_id end,
    lease_actor_id = coalesce(p_actor, lease_actor_id), lease_job_id = coalesce(p_jid, lease_job_id), lease_expires_at = coalesce(p_exp, lease_expires_at)
   where team_id = p_team_id and record_key = p_key and revision = p_expected;
  return v_old_json;
end;
$$;
revoke all on function private.workflow_verify_lease(public.workflow_records, uuid, text), private.workflow_entry_sig(jsonb),
  private.workflow_record_events(bigint, text, bigint, jsonb, jsonb, text, bigint, uuid),
  private.workflow_cas_write(bigint, text, bigint, bigint, text, uuid, text, bigint, text, timestamptz) from public, anon, authenticated;

create or replace function public.workflow_record_read(p_team_id bigint, p_key text, p_probe boolean default false)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_rec public.workflow_records; v_locked boolean;
begin
  perform private.workflow_resolve_access(p_team_id, p_key, false);
  select * into v_rec from public.workflow_records where team_id = p_team_id and record_key = p_key;
  if not found then return jsonb_build_object('locked', false, 'revision', 0, 'body', '', 'leaseExpiresAt', null, 'leaseOwnerIsSelf', false, 'serverNow', clock_timestamp()); end if;
  v_locked := coalesce(v_rec.lease_expires_at > clock_timestamp(), false);
  return jsonb_build_object('locked', v_locked, 'revision', v_rec.revision, 'body', case when coalesce(p_probe, false) then '' else v_rec.body end,
    'leaseExpiresAt', case when v_locked then v_rec.lease_expires_at else null end, 'leaseOwnerIsSelf', v_locked and v_rec.lease_user_id = auth.uid(), 'serverNow', clock_timestamp());
end;
$$;

create or replace function public.workflow_draft_save(p_team_id bigint, p_key text, p_expected bigint, p_body text)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_acc record; v_json jsonb; v_old jsonb;
begin
  select * into v_acc from private.workflow_resolve_access(p_team_id, p_key, true);
  v_json := private.workflow_guard_body(p_team_id, p_key, v_acc.o_req_id, p_body);
  if coalesce(v_json#>>'{job,status}', '') in ('queued', 'running') then raise exception '[LEASE_REQUIRED] 启动或运行任务必须通过租约领取 RPC' using errcode = '42501'; end if;
  v_old := private.workflow_cas_write(p_team_id, p_key, v_acc.o_req_id, p_expected, p_body);
  if v_acc.o_req_id is not null and v_json ? 'run' then
    if jsonb_array_length(coalesce(v_json#>'{run,log}', '[]'::jsonb)) > (case when (v_old#>>'{run,runId}') = (v_json#>>'{run,runId}') then jsonb_array_length(coalesce(v_old#>'{run,log}', '[]'::jsonb)) else 0 end) then
      raise exception '[TRANSITION_REQUIRED] 草稿保存不能追加运行事件';
    end if;
    if (v_old#>>'{run,runId}') is not null and (v_old#>>'{run,runId}') = (v_json#>>'{run,runId}')
       and ((v_json#>>'{run,cursor}') is distinct from (v_old#>>'{run,cursor}') or (v_json#>>'{run,revision}') is distinct from (v_old#>>'{run,revision}')) then raise exception '[INVALID_TRANSITION] 没有事件不能推进状态'; end if;
  end if;
  perform private.workflow_record_events(p_team_id, p_key, v_acc.o_req_id, v_old, v_json, 'draft', v_acc.o_actor_id, null);
  return jsonb_build_object('locked', false, 'revision', p_expected + 1, 'body', '', 'serverNow', clock_timestamp());
end;
$$;

create or replace function public.workflow_transition(p_team_id bigint, p_key text, p_expected bigint, p_body text)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_acc record; v_json jsonb; v_old jsonb;
begin
  select * into v_acc from private.workflow_resolve_access(p_team_id, p_key, true);
  if v_acc.o_req_id is null or coalesce(p_expected, 0) <= 0 then raise exception '[CAS_INVALID] 节点操作必须引用已保存的需求运行'; end if;
  v_json := private.workflow_guard_body(p_team_id, p_key, v_acc.o_req_id, p_body);
  if coalesce(v_json#>>'{job,status}', '') in ('queued', 'running') then raise exception '[LEASE_REQUIRED] 自动执行任务必须通过租约领取 RPC' using errcode = '42501'; end if;
  v_old := private.workflow_cas_write(p_team_id, p_key, v_acc.o_req_id, p_expected, p_body);
  if v_old#>>'{run,runId}' is null or v_old#>>'{run,runId}' is distinct from v_json#>>'{run,runId}'
     or jsonb_array_length(coalesce(v_json#>'{run,log}', '[]'::jsonb)) <> jsonb_array_length(coalesce(v_old#>'{run,log}', '[]'::jsonb)) + 1 then raise exception '[INVALID_TRANSITION] 人工节点操作必须追加一个事件'; end if;
  perform private.workflow_record_events(p_team_id, p_key, v_acc.o_req_id, v_old, v_json, 'draft', v_acc.o_actor_id, null);
  return jsonb_build_object('locked', false, 'revision', p_expected + 1, 'body', '', 'serverNow', clock_timestamp());
end;
$$;

create or replace function public.workflow_lease_acquire(p_team_id bigint, p_key text, p_expected bigint, p_body text, p_job_id text, p_ttl_seconds integer default 90)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_acc record; v_json jsonb; v_old jsonb; v_jid text := btrim(coalesce(p_job_id, '')); v_lid uuid := pg_catalog.gen_random_uuid();
  v_tok text := replace(pg_catalog.gen_random_uuid()::text, '-', '') || replace(pg_catalog.gen_random_uuid()::text, '-', '');
  v_exp timestamptz := clock_timestamp() + make_interval(secs => least(greatest(coalesce(p_ttl_seconds, 90), 15), 300));
begin
  select * into v_acc from private.workflow_resolve_access(p_team_id, p_key, true);
  if v_jid = '' or char_length(v_jid) > 128 then raise exception '[INVALID_JOB] 任务 ID 无效'; end if;
  v_json := private.workflow_guard_body(p_team_id, p_key, v_acc.o_req_id, p_body);
  if coalesce(v_json#>>'{job,status}', '') <> 'queued' or coalesce(v_json#>>'{job,id}', '') <> v_jid then raise exception '[INVALID_JOB] 领取租约时 job.status 必须为 queued 且 job.id 需匹配'; end if;
  v_old := private.workflow_cas_write(p_team_id, p_key, v_acc.o_req_id, p_expected, p_body, v_lid, private.workflow_hash(v_tok), v_acc.o_actor_id, v_jid, v_exp);
  perform private.workflow_record_events(p_team_id, p_key, v_acc.o_req_id, v_old, v_json, 'leased', v_acc.o_actor_id, v_lid);
  return jsonb_build_object('locked', true, 'revision', p_expected + 1, 'leaseId', v_lid, 'leaseToken', v_tok, 'expiresAt', v_exp, 'serverNow', clock_timestamp());
end;
$$;

create or replace function public.workflow_lease_renew(p_team_id bigint, p_key text, p_lease_id uuid, p_lease_token text, p_ttl_seconds integer default 90)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_rec public.workflow_records; v_exp timestamptz := clock_timestamp() + make_interval(secs => least(greatest(coalesce(p_ttl_seconds, 90), 15), 300));
begin
  perform private.workflow_resolve_access(p_team_id, p_key, true);
  select * into v_rec from public.workflow_records where team_id = p_team_id and record_key = p_key for update;
  if not found then raise exception '[LEASE_NOT_FOUND] 任务执行租约不存在或已释放'; end if;
  perform private.workflow_verify_lease(v_rec, p_lease_id, p_lease_token);
  update public.workflow_records set lease_expires_at = v_exp where team_id = p_team_id and record_key = p_key;
  return jsonb_build_object('locked', true, 'leaseId', v_rec.lease_id, 'expiresAt', v_exp, 'serverNow', clock_timestamp());
end;
$$;

create or replace function public.workflow_lease_commit(p_team_id bigint, p_key text, p_expected bigint, p_body text, p_lease_id uuid, p_lease_token text, p_action text, p_ttl_seconds integer default 90)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_acc record; v_rec public.workflow_records; v_old jsonb; v_json jsonb; v_st text; v_jid text; v_exp timestamptz := clock_timestamp() + make_interval(secs => least(greatest(coalesce(p_ttl_seconds, 90), 15), 300));
begin
  select * into v_acc from private.workflow_resolve_access(p_team_id, p_key, true);
  if p_expected is null or p_expected <= 0 then raise exception '[CAS_INVALID] expectedRevision 必须为正整数'; end if;
  if coalesce(p_action, '') not in ('save', 'complete', 'interrupt', 'release') then raise exception '[INVALID_ACTION] 不支持的租约提交动作'; end if;
  if coalesce(p_body, '') <> '' and (position(nullif(p_lease_token, '') in p_body) > 0 or position(p_lease_id::text in p_body) > 0) then raise exception '[FORBIDDEN_SECRET_FIELD] 共享内容含私有租约凭据'; end if;
  select * into v_rec from public.workflow_records where team_id = p_team_id and record_key = p_key for update;
  if not found then raise exception '[RECORD_NOT_FOUND] 编排记录不存在'; end if;
  if v_rec.revision <> p_expected then raise exception '[CAS_CONFLICT] 其他窗口已修改编排，请重新打开需求'; end if;
  perform private.workflow_verify_lease(v_rec, p_lease_id, p_lease_token);
  if p_action = 'release' and coalesce(p_body, '') = '' then
    update public.workflow_records set lease_id = null, lease_token_hash = null, lease_user_id = null, lease_actor_id = null, lease_job_id = null, lease_expires_at = null where team_id = p_team_id and record_key = p_key;
    return jsonb_build_object('locked', false, 'revision', v_rec.revision, 'leaseId', v_rec.lease_id, 'expiresAt', null, 'serverNow', clock_timestamp());
  end if;
  v_json := private.workflow_guard_body(p_team_id, p_key, v_acc.o_req_id, p_body);
  v_st := coalesce(v_json#>>'{job,status}', ''); v_jid := coalesce(v_json#>>'{job,id}', '');
  if (p_action = 'save' and (v_st not in ('queued', 'running') or v_jid <> v_rec.lease_job_id)) or (p_action = 'complete' and v_st <> '')
     or (p_action = 'interrupt' and (v_st <> 'interrupted' or (v_jid <> '' and v_jid <> v_rec.lease_job_id))) or (p_action = 'release' and v_st in ('queued', 'running')) then raise exception '[INVALID_JOB_STATE] 租约提交动作与 job 状态不匹配'; end if;
  begin v_old := v_rec.body::jsonb; exception when others then v_old := null; end;
  update public.workflow_records set body = p_body, revision = revision + 1, schema_version = 1, updated_at = clock_timestamp(),
    lease_id = case when p_action = 'save' then lease_id else null end, lease_token_hash = case when p_action = 'save' then lease_token_hash else null end,
    lease_user_id = case when p_action = 'save' then lease_user_id else null end, lease_actor_id = case when p_action = 'save' then lease_actor_id else null end,
    lease_job_id = case when p_action = 'save' then lease_job_id else null end, lease_expires_at = case when p_action = 'save' then v_exp else null end
   where team_id = p_team_id and record_key = p_key and revision = p_expected;
  perform private.workflow_record_events(p_team_id, p_key, v_acc.o_req_id, v_old, v_json, 'leased', v_acc.o_actor_id, v_rec.lease_id);
  return jsonb_build_object('locked', p_action = 'save', 'revision', v_rec.revision + 1, 'leaseId', v_rec.lease_id, 'expiresAt', case when p_action = 'save' then v_exp else null end, 'serverNow', clock_timestamp());
end;
$$;

create or replace function public.workflow_record_command(p_team_id bigint, p_key text, p_expected bigint, p_body text, p_owner text)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  if coalesce(p_owner, '') <> '' then raise exception '[LEASE_CREDENTIALS_REQUIRED] 租约操作必须使用独立凭据 RPC' using errcode = '42501'; end if;
  if coalesce(p_body, '') = '' then return public.workflow_record_read(p_team_id, p_key, coalesce(p_expected, 0) < 0); end if;
  return public.workflow_draft_save(p_team_id, p_key, p_expected, p_body);
end;
$$;

revoke all on function public.workflow_record_read(bigint, text, boolean), public.workflow_draft_save(bigint, text, bigint, text),
  public.workflow_transition(bigint, text, bigint, text), public.workflow_lease_acquire(bigint, text, bigint, text, text, integer),
  public.workflow_lease_renew(bigint, text, uuid, text, integer), public.workflow_lease_commit(bigint, text, bigint, text, uuid, text, text, integer),
  public.workflow_record_command(bigint, text, bigint, text, text) from public, anon;
grant execute on function public.workflow_record_read(bigint, text, boolean), public.workflow_draft_save(bigint, text, bigint, text),
  public.workflow_transition(bigint, text, bigint, text), public.workflow_lease_acquire(bigint, text, bigint, text, text, integer),
  public.workflow_lease_renew(bigint, text, uuid, text, integer), public.workflow_lease_commit(bigint, text, bigint, text, uuid, text, text, integer),
  public.workflow_record_command(bigint, text, bigint, text, text) to authenticated;
