-- Phase 1-B-F2 (3/5): Append-only critical event protection and shared actor/freeze/lease guards.

create or replace function private.workflow_resolve_access(
  p_team_id bigint,
  p_key text,
  p_for_write boolean,
  out o_actor_id bigint,
  out o_req_id bigint
) returns record
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_req public.requirements;
begin
  if auth.uid() is null then
    raise exception '[UNAUTHENTICATED] 请先登录账号' using errcode = '42501';
  end if;

  if p_for_write then
    -- Canonical lock order: teams (share) -> requirements (share) -> workflow_records (update) -> workflow_leases (update).
    perform 1 from public.teams where id = p_team_id for share;
  end if;

  o_actor_id := private.discussion_actor(p_team_id);
  if o_actor_id is null then
    raise exception '[TEAM_ACCESS_REVOKED] 非团队成员或权限已撤销' using errcode = '42501';
  end if;

  if p_key ~ '^req:[1-9][0-9]*$' then
    begin
      o_req_id := substring(p_key from 5)::bigint;
    exception when numeric_value_out_of_range then
      raise exception '[INVALID_KEY] 无效需求编号';
    end;
    if p_for_write then
      select * into v_req from public.requirements where team_id = p_team_id and id = o_req_id for share;
    else
      select * into v_req from public.requirements where team_id = p_team_id and id = o_req_id;
    end if;
    if not found then
      raise exception '[REQUIREMENT_NOT_FOUND] 需求不存在或不属于当前团队';
    end if;
    if p_for_write then
      if v_req.state = 'canceled' then
        raise exception '[REQUIREMENT_CANCELED] 需求已取消，无法修改编排记录';
      end if;
      if v_req.parent_id is not null and exists (
        select 1 from public.requirements p
         where p.team_id = p_team_id and p.id = v_req.parent_id and p.state = 'canceled'
      ) then
        raise exception '[PARENT_CANCELED] 父需求已取消，无法修改编排记录';
      end if;
      if v_req.version_id is not null then
        perform private.check_open(p_team_id, v_req.version_id);
      end if;
    end if;
  elsif p_key like 'line:%' and char_length(p_key) between 6 and 1024 then
    o_req_id := null;
  else
    raise exception '[INVALID_KEY] 无效编排配置';
  end if;
end;
$$;
revoke all on function private.workflow_resolve_access(bigint, text, boolean) from public, anon, authenticated;

create or replace function private.workflow_verify_lease(
  p_team_id bigint,
  p_key text,
  p_lease_id uuid,
  p_lease_token text,
  p_lock boolean default true
) returns public.workflow_leases
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_lease public.workflow_leases;
  v_hash text;
begin
  if p_lease_id is null or coalesce(p_lease_token, '') = '' or char_length(p_lease_token) < 32 then
    raise exception '[LEASE_CREDENTIAL_INVALID] 缺少有效租约凭据' using errcode = '42501';
  end if;
  if p_lock then
    select * into v_lease
      from public.workflow_leases
     where team_id = p_team_id and record_key = p_key
     for update;
  else
    select * into v_lease
      from public.workflow_leases
     where team_id = p_team_id and record_key = p_key;
  end if;
  if not found then
    raise exception '[LEASE_NOT_FOUND] 任务执行租约不存在或已释放';
  end if;
  if v_lease.expires_at <= now() then
    raise exception '[LEASE_EXPIRED] 任务执行权已过期，请重新打开需求';
  end if;
  if v_lease.owner_user_id is distinct from auth.uid() then
    raise exception '[LEASE_OWNER_MISMATCH] 不能操作其他账号持有的任务租约' using errcode = '42501';
  end if;
  v_hash := private.workflow_hash_token(p_lease_token);
  if v_lease.lease_id is distinct from p_lease_id or not private.workflow_const_eq(v_lease.token_hash, v_hash) then
    raise exception '[LEASE_CREDENTIAL_INVALID] 租约实例或凭据不匹配' using errcode = '42501';
  end if;
  return v_lease;
end;
$$;
revoke all on function private.workflow_verify_lease(bigint, text, uuid, text, boolean) from public, anon, authenticated;

create or replace function private.workflow_check_protected(
  p_team_id bigint,
  p_key text,
  p_req_id bigint,
  p_old jsonb,
  p_new jsonb,
  p_mode text,
  p_actor_id bigint,
  p_lease_id uuid default null
) returns void
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_old_prev jsonb := coalesce(p_old->'previous', '[]'::jsonb);
  v_new_prev jsonb := coalesce(p_new->'previous', '[]'::jsonb);
  v_old_prev_len integer := case when jsonb_typeof(v_old_prev) = 'array' then jsonb_array_length(v_old_prev) else 0 end;
  v_new_prev_len integer := case when jsonb_typeof(v_new_prev) = 'array' then jsonb_array_length(v_new_prev) else 0 end;
  v_old_log jsonb := coalesce(p_old->'run'->'log', '[]'::jsonb);
  v_new_log jsonb := coalesce(p_new->'run'->'log', '[]'::jsonb);
  v_old_log_len integer := case when jsonb_typeof(v_old_log) = 'array' then jsonb_array_length(v_old_log) else 0 end;
  v_new_log_len integer := case when jsonb_typeof(v_new_log) = 'array' then jsonb_array_length(v_new_log) else 0 end;
  v_relaunch boolean := false;
  v_start_idx integer := 0;
  v_i integer;
  v_entry jsonb;
  v_old_entry jsonb;
  v_kind text;
  v_signoff jsonb;
  v_prod jsonb;
  v_chk jsonb;
  v_uid uuid := auth.uid();
  v_slot text;
begin
  if p_req_id is null then return; end if;

  if p_new->'pending' ? 'approvedBy' and jsonb_typeof(p_new->'pending'->'approvedBy') is distinct from 'null'
     and (p_new->'pending'->>'approvedBy')::bigint is distinct from p_actor_id then
    raise exception '[APPROVER_SPOOF] 不能代他人填写审批人身份' using errcode = '42501';
  end if;

  if v_new_prev_len < v_old_prev_len or v_new_prev_len > v_old_prev_len + 1 then
    raise exception '[RECEIPT_TAMPER] 历史运行记录不可删除或篡改';
  end if;
  for v_i in 0..(v_old_prev_len - 1) loop
    if v_new_prev->v_i is distinct from v_old_prev->v_i then
      raise exception '[RECEIPT_TAMPER] 历史运行记录不可修改';
    end if;
  end loop;
  if v_new_prev_len = v_old_prev_len + 1 then
    if p_old is null or jsonb_typeof(p_old->'run') is distinct from 'object' or v_new_prev->v_old_prev_len is distinct from p_old->'run' then
      raise exception '[RECEIPT_TAMPER] 归档运行记录与当前记录不匹配';
    end if;
    v_relaunch := true;
  end if;

  if not v_relaunch and jsonb_typeof(p_old->'run') = 'object' then
    if jsonb_typeof(p_new->'run') is distinct from 'object' or v_new_log_len < v_old_log_len then
      raise exception '[RECEIPT_TAMPER] 关键运行日志不可截断或清空';
    end if;
    for v_i in 0..(v_old_log_len - 1) loop
      v_old_entry := v_old_log->v_i;
      if coalesce(v_old_entry->>'kind', '') in ('freeze', 'edit', 'verify', 'pass', 'reject')
         or v_old_entry ? 'check' or v_old_entry ? 'product' or v_old_entry ? 'approvedBy' then
        if v_new_log->v_i is distinct from v_old_entry then
          raise exception '[RECEIPT_TAMPER] 已确认的关键事件或回执不可覆盖';
        end if;
      end if;
    end loop;
    v_start_idx := v_old_log_len;
  end if;

  if jsonb_typeof(p_new->'run') is distinct from 'object' then return; end if;

  for v_i in v_start_idx..(v_new_log_len - 1) loop
    v_entry := v_new_log->v_i;
    v_kind := coalesce(v_entry->>'kind', '');
    v_slot := coalesce(v_entry->'step'->>'slot', '');

    if v_kind = 'freeze' then
      v_signoff := private.workflow_check_signoff(p_team_id, p_req_id, (p_new->'run'->>'revision')::integer, p_new->'run'->>'snapshot');
      if not coalesce((v_signoff->>'ok')::boolean, false) then
        raise exception '[%] %', v_signoff->>'errorCode', v_signoff->>'message';
      end if;
      insert into public.workflow_trusted_receipts(team_id, record_key, requirement_id, event_kind, step_id, round,
        actor_id, user_id, handoff_revision, snapshot_hash, lease_id, receipt_json)
      values (p_team_id, p_key, p_req_id, 'freeze', coalesce(v_entry->'step'->>'id', 'freeze'), (v_entry->>'round')::integer,
        (v_signoff->>'signerActorId')::bigint, v_uid, (v_signoff->>'handoffRevision')::integer, v_signoff->>'snapshotHash', p_lease_id,
        jsonb_build_object('confirmEventId', v_signoff->'confirmEventId', 'signerActorId', v_signoff->'signerActorId'));
    end if;

    if v_kind = 'edit' or (v_entry ? 'product' and jsonb_typeof(v_entry->'product') = 'object') then
      if p_mode <> 'leased' then
        raise exception '[RECEIPT_FORGERY_BLOCKED] 普通草稿写入不能伪造研发交付产物' using errcode = '42501';
      end if;
      v_signoff := private.workflow_check_signoff(p_team_id, p_req_id, (p_new->'run'->>'revision')::integer, p_new->'run'->>'snapshot');
      if not coalesce((v_signoff->>'ok')::boolean, false) then
        raise exception '[%] %', v_signoff->>'errorCode', v_signoff->>'message';
      end if;
      v_prod := v_entry->'product';
      if jsonb_typeof(v_prod) is distinct from 'object' then raise exception '[INVALID_PRODUCT] edit 条目缺少 product'; end if;
      if not exists (
        select 1 from public.deliveries d
         where d.team_id = p_team_id and d.requirement_id = p_req_id
           and ((v_prod->'target'->>'projectId') is null or d.project_id = (v_prod->'target'->>'projectId')::bigint)
           and d.group_name = v_prod->'target'->>'group' and d.branch = v_prod->'target'->>'branch'
      ) then
        raise exception '[DELIVERY_TARGET_MISMATCH] 交付产物与需求绑定目标不匹配';
      end if;
      insert into public.workflow_trusted_receipts(team_id, record_key, requirement_id, event_kind, step_id, round, actor_id, user_id,
        handoff_revision, snapshot_hash, project_id, group_name, branch, artifact, digest, base_commit, lease_id, receipt_json)
      values (p_team_id, p_key, p_req_id, 'delivery_product', coalesce(v_entry->'step'->>'id', 'coder'), (v_entry->>'round')::integer,
        p_actor_id, v_uid, (v_signoff->>'handoffRevision')::integer, v_signoff->>'snapshotHash',
        (v_prod->'target'->>'projectId')::bigint, v_prod->'target'->>'group', v_prod->'target'->>'branch',
        v_prod->'result'->>'artifact', v_prod->'result'->>'digest', v_prod->'result'->>'baseCommit', p_lease_id,
        jsonb_build_object('summary', coalesce(v_prod->'result'->>'summary', '')));
    end if;

    if v_kind = 'verify' or (v_entry ? 'check' and jsonb_typeof(v_entry->'check') = 'object') then
      if p_mode <> 'leased' then
        raise exception '[RECEIPT_FORGERY_BLOCKED] 普通草稿写入不能伪造独立验证回执' using errcode = '42501';
      end if;
      v_chk := v_entry->'check';
      if jsonb_typeof(v_chk) is distinct from 'object' then raise exception '[INVALID_CHECK] verify 条目缺少 check'; end if;
      if not exists (
        select 1 from public.workflow_trusted_receipts r
         where r.team_id = p_team_id and r.record_key = p_key and r.event_kind = 'delivery_product'
           and r.artifact = v_chk->>'artifact' and r.digest = v_chk->>'digest' and r.base_commit = v_chk->>'base'
      ) then
        raise exception '[RECEIPT_MISMATCH] 验证回执未匹配到可信交付产物';
      end if;
      if v_chk->>'status' = 'manual' and exists (
        select 1 from public.workflow_trusted_receipts r
         where r.team_id = p_team_id and r.record_key = p_key and r.event_kind = 'verify_receipt'
           and r.artifact = v_chk->>'artifact' and r.status = 'failed'
      ) then
        raise exception '[RECEIPT_DOWNGRADE] 失败验证回执不能被降级为 manual';
      end if;
      insert into public.workflow_trusted_receipts(team_id, record_key, requirement_id, event_kind, step_id, round, actor_id, user_id,
        artifact, digest, base_commit, status, lease_id, receipt_json)
      values (p_team_id, p_key, p_req_id, 'verify_receipt', coalesce(v_entry->'step'->>'id', 'tester'), (v_entry->>'round')::integer,
        p_actor_id, v_uid, v_chk->>'artifact', v_chk->>'digest', v_chk->>'base', v_chk->>'status', p_lease_id,
        jsonb_build_object('report', left(coalesce(v_chk->>'report', ''), 4000)));
    end if;

    if v_entry ? 'approvedBy' and jsonb_typeof(v_entry->'approvedBy') is distinct from 'null' then
      if (v_entry->>'approvedBy')::bigint is distinct from p_actor_id then
        raise exception '[APPROVER_SPOOF] 审批人身份与当前认证账号不符' using errcode = '42501';
      end if;
      if v_entry->'step' ? 'approverId' and jsonb_typeof(v_entry->'step'->'approverId') is distinct from 'null'
         and (v_entry->'step'->>'approverId')::bigint is distinct from p_actor_id then
        raise exception '[APPROVER_MISMATCH] 仅指定审批人可确认此节点' using errcode = '42501';
      end if;
      insert into public.workflow_trusted_receipts(team_id, record_key, requirement_id, event_kind, step_id, round, actor_id, user_id, lease_id, receipt_json)
      values (p_team_id, p_key, p_req_id, 'approval', coalesce(v_entry->'step'->>'id', 'approval'), (v_entry->>'round')::integer,
        p_actor_id, v_uid, p_lease_id, jsonb_build_object('approvedBy', p_actor_id));
    end if;

    if v_kind in ('pass', 'reject') then
      if v_entry ? 'operatorId' and jsonb_typeof(v_entry->'operatorId') is distinct from 'null'
         and (v_entry->>'operatorId')::bigint is distinct from p_actor_id then
        raise exception '[OPERATOR_SPOOF] 操作人身份与当前认证账号不符' using errcode = '42501';
      end if;
      if v_kind = 'pass' and v_slot = 'review' then
        insert into public.workflow_trusted_receipts(team_id, record_key, requirement_id, event_kind, step_id, round, actor_id, user_id, lease_id, receipt_json)
        values (p_team_id, p_key, p_req_id, 'review_decision', coalesce(v_entry->'step'->>'id', 'review'), (v_entry->>'round')::integer,
          p_actor_id, v_uid, p_lease_id, jsonb_build_object('text', left(coalesce(v_entry->>'text', ''), 4000)));
      end if;
    end if;
  end loop;
end;
$$;
revoke all on function private.workflow_check_protected(bigint, text, bigint, jsonb, jsonb, text, bigint, uuid) from public, anon, authenticated;
