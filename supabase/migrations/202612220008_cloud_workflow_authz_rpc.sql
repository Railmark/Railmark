-- Phase 1-B-F2 (5/5): Trusted cloud execution authorization RPC for Go Worker & desktop execution.
-- Never requires service_role or embedded desktop secrets; authenticates strictly via caller JWT (auth.uid()).

create or replace function public.workflow_execution_authorize(
  p_team_id bigint,
  p_requirement_id bigint,
  p_action text,
  p_snapshot text default null,
  p_handoff_revision integer default null,
  p_project_id bigint default null,
  p_group text default null,
  p_branch text default null,
  p_lease_id uuid default null,
  p_lease_token text default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_now timestamptz := now();
  v_actor_id bigint;
  v_req public.requirements;
  v_action text := lower(btrim(coalesce(p_action, '')));
  v_phase text;
  v_lease_required boolean := false;
  v_delivery_required boolean := false;
  v_signoff jsonb := null;
  v_delivery jsonb := null;
  v_proj public.projects;
  v_del public.deliveries;
  v_lease public.workflow_leases;
  v_lease_valid boolean := false;
  v_lease_expires timestamptz := null;
  v_rec_key text;
  v_auth_until timestamptz;
  v_deny constant jsonb := jsonb_build_object('authorized', false, 'serverNow', now());
begin
  if auth.uid() is null then
    return v_deny || jsonb_build_object('errorCode', 'UNAUTHENTICATED', 'message', '请先登录账号');
  end if;

  if v_action in ('clarify', 'spec_review') then
    v_phase := 'pre_signoff';
  elsif v_action in ('locate', 'review') then
    v_phase := 'post_signoff';
  elsif v_action in ('edit', 'verify', 'commit_result') then
    v_phase := 'post_signoff';
    v_lease_required := true;
    v_delivery_required := true;
  else
    return v_deny || jsonb_build_object('errorCode', 'INVALID_ACTION', 'message', '不支持的执行授权动作');
  end if;

  v_actor_id := private.discussion_actor(p_team_id);
  if v_actor_id is null then
    return v_deny || jsonb_build_object('errorCode', 'TEAM_ACCESS_REVOKED', 'message', '非团队成员或权限已撤销');
  end if;

  -- Verify requirement ownership without leaking cross-team existence.
  select * into v_req from public.requirements where team_id = p_team_id and id = p_requirement_id;
  if not found then
    return v_deny || jsonb_build_object('errorCode', 'REQUIREMENT_NOT_FOUND', 'message', '需求不存在或不属于当前团队');
  end if;
  if v_req.state = 'canceled' then
    return v_deny || jsonb_build_object('errorCode', 'REQUIREMENT_CANCELED', 'message', '需求已取消，无法执行');
  end if;
  if v_req.parent_id is not null and exists (
    select 1 from public.requirements p
     where p.team_id = p_team_id and p.id = v_req.parent_id and p.state = 'canceled'
  ) then
    return v_deny || jsonb_build_object('errorCode', 'PARENT_CANCELED', 'message', '父需求已取消，无法执行');
  end if;
  if v_req.version_id is not null and not exists (
    select 1 from public.versions v
     where v.team_id = p_team_id and v.id = v_req.version_id and v.state = 'open'
  ) then
    return v_deny || jsonb_build_object('errorCode', 'VERSION_RELEASED', 'message', '所属版本已发布冻结，无法执行');
  end if;

  v_rec_key := 'req:' || p_requirement_id::text;

  -- Post-signoff actions MUST pass authoritative product signoff verification.
  if v_phase = 'post_signoff' then
    v_signoff := private.workflow_check_signoff(p_team_id, p_requirement_id, p_handoff_revision, p_snapshot);
    if not coalesce((v_signoff->>'ok')::boolean, false) then
      return v_deny || jsonb_build_object(
        'errorCode', v_signoff->>'errorCode',
        'message', v_signoff->>'message',
        'phase', v_phase,
        'handoffRevision', v_signoff->'handoffRevision',
        'handoffStatus', v_signoff->'handoffStatus'
      );
    end if;
  end if;

  -- Validate project, group, and branch against authoritative deliveries & projects tables.
  if v_delivery_required or p_project_id is not null then
    if p_project_id is null or p_project_id <= 0 or coalesce(btrim(p_group), '') = '' or coalesce(btrim(p_branch), '') = '' then
      return v_deny || jsonb_build_object('errorCode', 'DELIVERY_TARGET_MISMATCH', 'message', '缺少有效的交付项目、分组或分支');
    end if;
    select * into v_proj from public.projects where team_id = p_team_id and id = p_project_id;
    if not found then
      return v_deny || jsonb_build_object('errorCode', 'DELIVERY_TARGET_MISMATCH', 'message', '交付项目不存在或不属于当前团队');
    end if;
    select * into v_del from public.deliveries
     where team_id = p_team_id
       and requirement_id = p_requirement_id
       and project_id = p_project_id
       and group_name = btrim(p_group)
       and branch = btrim(p_branch);
    if not found then
      return v_deny || jsonb_build_object('errorCode', 'DELIVERY_TARGET_MISMATCH', 'message', '交付目标项目、分组或分支与需求当前绑定不一致');
    end if;
    v_delivery := jsonb_build_object(
      'projectId', v_proj.id,
      'projectName', v_proj.name,
      'canonicalRemote', v_proj.canonical_remote,
      'group', v_del.group_name,
      'branch', v_del.branch,
      'baseBranch', v_del.base_branch,
      'pushTarget', v_del.push_target
    );
  end if;

  -- Validate exclusive lease credentials when required or supplied.
  if v_lease_required or p_lease_id is not null or coalesce(p_lease_token, '') <> '' then
    if p_lease_id is null or coalesce(p_lease_token, '') = '' then
      return v_deny || jsonb_build_object('errorCode', 'LEASE_REQUIRED', 'message', '此操作需要有效的执行租约凭据');
    end if;
    begin
      v_lease := private.workflow_verify_lease(p_team_id, v_rec_key, p_lease_id, p_lease_token, false);
      v_lease_valid := true;
      v_lease_expires := v_lease.expires_at;
    exception when others then
      return v_deny || jsonb_build_object(
        'errorCode', coalesce(substring(sqlerrm from '^\[([A-Z_]+)\]'), 'LEASE_CREDENTIAL_INVALID'),
        'message', regexp_replace(sqlerrm, '^\[[A-Z_]+\]\s*', '')
      );
    end;
  end if;

  v_auth_until := v_now + interval '60 seconds';
  if v_lease_expires is not null and v_lease_expires < v_auth_until then
    v_auth_until := v_lease_expires;
  end if;

  return jsonb_build_object(
    'authorized', true,
    'authzId', pg_catalog.gen_random_uuid(),
    'teamId', p_team_id,
    'requirementId', p_requirement_id,
    'recordKey', v_rec_key,
    'action', v_action,
    'phase', v_phase,
    'mode', case when v_phase = 'pre_signoff' or v_action in ('locate', 'review') then 'readonly' else 'execute' end,
    'actorId', v_actor_id,
    'userId', auth.uid(),
    'signoff', case when v_signoff is null then null else jsonb_build_object(
      'handoffRevision', v_signoff->'handoffRevision',
      'handoffStatus', v_signoff->'handoffStatus',
      'signerActorId', v_signoff->'signerActorId',
      'signerActorName', v_signoff->'signerActorName',
      'signedAt', v_signoff->'signedAt',
      'confirmEventId', v_signoff->'confirmEventId',
      'snapshotHash', v_signoff->'snapshotHash',
      'sourceHash', v_signoff->'sourceHash'
    ) end,
    'delivery', v_delivery,
    'leaseValid', v_lease_valid,
    'leaseRequired', v_lease_required,
    'leaseId', case when v_lease_valid then v_lease.lease_id else null end,
    'leaseExpiresAt', v_lease_expires,
    'serverNow', v_now,
    'validUntil', v_auth_until
  );
end;
$$;

revoke all on function public.workflow_execution_authorize(
  bigint, bigint, text, text, integer, bigint, text, text, uuid, text
) from public, anon;

grant execute on function public.workflow_execution_authorize(
  bigint, bigint, text, text, integer, bigint, text, text, uuid, text
) to authenticated;

-- Dedicated constrained write path for server-verified critical receipts.
create or replace function public.workflow_receipt_record(
  p_team_id bigint,
  p_key text,
  p_event_kind text,
  p_step_id text,
  p_round integer,
  p_receipt jsonb,
  p_lease_id uuid default null,
  p_lease_token text default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_acc record;
  v_lease public.workflow_leases;
  v_lease_id uuid := null;
  v_signoff jsonb;
  v_id bigint;
  v_artifact text := nullif(btrim(coalesce(p_receipt->>'artifact', '')), '');
  v_digest text := nullif(btrim(coalesce(p_receipt->>'digest', '')), '');
  v_base text := nullif(btrim(coalesce(p_receipt->>'base', '')), '');
  v_status text := nullif(btrim(coalesce(p_receipt->>'status', '')), '');
  v_proj_id bigint := nullif((p_receipt->>'projectId')::bigint, 0);
  v_group text := nullif(btrim(coalesce(p_receipt->>'group', '')), '');
  v_branch text := nullif(btrim(coalesce(p_receipt->>'branch', '')), '');
begin
  select * into v_acc from private.workflow_resolve_access(p_team_id, p_key, true);
  if v_acc.o_req_id is null then raise exception '[INVALID_KEY] 关键回执仅支持需求级记录'; end if;
  if p_event_kind not in ('delivery_product', 'verify_receipt', 'approval', 'review_decision') then
    raise exception '[INVALID_EVENT_KIND] 不支持的回执类型';
  end if;
  if not exists (select 1 from public.workflow_records where team_id = p_team_id and record_key = p_key for update) then
    raise exception '[RECORD_NOT_FOUND] 编排记录不存在';
  end if;

  if p_event_kind in ('delivery_product', 'verify_receipt') then
    v_lease := private.workflow_verify_lease(p_team_id, p_key, p_lease_id, p_lease_token, true);
    v_lease_id := v_lease.lease_id;
    if v_artifact is null or v_digest is null or v_base is null then
      raise exception '[INVALID_RECEIPT] 回执缺少 artifact/digest/base';
    end if;
    if p_event_kind = 'delivery_product' then
      v_signoff := private.workflow_check_signoff(p_team_id, v_acc.o_req_id, (p_receipt->>'handoffRevision')::integer, p_receipt->>'snapshot');
      if not coalesce((v_signoff->>'ok')::boolean, false) then
        raise exception '[%] %', v_signoff->>'errorCode', v_signoff->>'message';
      end if;
      if not exists (
        select 1 from public.deliveries d
         where d.team_id = p_team_id and d.requirement_id = v_acc.o_req_id
           and d.project_id = v_proj_id and d.group_name = v_group and d.branch = v_branch
      ) then
        raise exception '[DELIVERY_TARGET_MISMATCH] 交付目标与需求绑定不一致';
      end if;
    else
      if v_status not in ('passed', 'failed', 'manual') then
        raise exception '[INVALID_CHECK] 验证状态非法';
      end if;
      if not exists (
        select 1 from public.workflow_trusted_receipts r
         where r.team_id = p_team_id and r.record_key = p_key and r.event_kind = 'delivery_product'
           and r.artifact = v_artifact and r.digest = v_digest and r.base_commit = v_base
      ) then
        raise exception '[RECEIPT_MISMATCH] 验证回执未匹配到可信交付产物';
      end if;
      if v_status = 'manual' and exists (
        select 1 from public.workflow_trusted_receipts r
         where r.team_id = p_team_id and r.record_key = p_key and r.event_kind = 'verify_receipt'
           and r.artifact = v_artifact and r.status = 'failed'
      ) then
        raise exception '[RECEIPT_DOWNGRADE] 失败验证回执不能被降级为 manual';
      end if;
    end if;
  end if;

  insert into public.workflow_trusted_receipts(
    team_id, record_key, requirement_id, event_kind, step_id, round, actor_id, user_id,
    handoff_revision, snapshot_hash, project_id, group_name, branch,
    artifact, digest, base_commit, status, lease_id, receipt_json
  ) values (
    p_team_id, p_key, v_acc.o_req_id, p_event_kind, left(coalesce(btrim(p_step_id), p_event_kind), 128), greatest(coalesce(p_round, 1), 1),
    v_acc.o_actor_id, auth.uid(),
    (v_signoff->>'handoffRevision')::integer, v_signoff->>'snapshotHash', v_proj_id, v_group, v_branch,
    v_artifact, v_digest, v_base, v_status, v_lease_id,
    jsonb_build_object('report', left(coalesce(p_receipt->>'report', ''), 4000), 'summary', left(coalesce(p_receipt->>'summary', ''), 2000))
  ) returning id into v_id;

  return jsonb_build_object('id', v_id, 'eventKind', p_event_kind, 'actorId', v_acc.o_actor_id, 'recordedAt', now());
end;
$$;

revoke all on function public.workflow_receipt_record(bigint, text, text, text, integer, jsonb, uuid, text) from public, anon;
grant execute on function public.workflow_receipt_record(bigint, text, text, text, integer, jsonb, uuid, text) to authenticated;
