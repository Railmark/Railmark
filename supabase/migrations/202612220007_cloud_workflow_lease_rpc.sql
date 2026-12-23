-- Phase 1-B-F2 (4/5): Hardened read/draft/lease/receipt RPCs and fail-closed legacy wrapper.

create or replace function public.workflow_record_read(p_team_id bigint, p_key text, p_probe boolean default false)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_acc record; v_revision bigint; v_body text; v_locked boolean := false; v_expires timestamptz; v_owner_is_self boolean := false;
begin
  select * into v_acc from private.workflow_resolve_access(p_team_id, p_key, false);
  select r.revision, case when coalesce(p_probe, false) then '' else r.body end,
         coalesce(l.expires_at > now(), false),
         case when l.expires_at > now() then l.expires_at else null end,
         coalesce(l.expires_at > now() and l.owner_user_id = auth.uid(), false)
    into v_revision, v_body, v_locked, v_expires, v_owner_is_self
    from public.workflow_records r left join public.workflow_leases l on l.team_id = r.team_id and l.record_key = r.record_key
   where r.team_id = p_team_id and r.record_key = p_key;
  if not found then
    return jsonb_build_object('locked', false, 'revision', 0, 'body', '', 'leaseExpiresAt', null, 'leaseOwnerIsSelf', false, 'serverNow', now());
  end if;
  return jsonb_build_object('locked', v_locked, 'revision', v_revision, 'body', v_body, 'leaseExpiresAt', v_expires, 'leaseOwnerIsSelf', v_owner_is_self, 'serverNow', now());
end;
$$;

create or replace function public.workflow_draft_save(p_team_id bigint, p_key text, p_expected bigint, p_body text)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_acc record; v_json jsonb; v_old_json jsonb; v_old_body text; v_rev bigint; v_rows integer;
begin
  select * into v_acc from private.workflow_resolve_access(p_team_id, p_key, true);
  if coalesce(p_expected, -1) < 0 then raise exception '[CAS_INVALID] expected 修订必须 >= 0'; end if;
  v_json := private.workflow_validate_body(p_team_id, p_key, v_acc.o_req_id, p_body);
  if coalesce(v_json->'job'->>'status', '') in ('queued', 'running') then
    raise exception '[LEASE_REQUIRED] 启动或运行任务必须通过租约领取 RPC' using errcode = '42501';
  end if;
  if p_expected = 0 then
    insert into public.workflow_records(team_id, record_key, requirement_id, revision, schema_version, body, updated_at)
    values (p_team_id, p_key, v_acc.o_req_id, 1, 1, p_body, now()) on conflict (team_id, record_key) do nothing;
    get diagnostics v_rows = row_count;
    if v_rows <> 1 then raise exception '[CAS_CONFLICT] 其他窗口已修改编排，请重新打开需求'; end if;
    v_old_json := null; v_rev := 1;
  else
    select body, revision into v_old_body, v_rev from public.workflow_records where team_id = p_team_id and record_key = p_key for update;
    if not found or v_rev <> p_expected then raise exception '[CAS_CONFLICT] 其他窗口已修改编排，请重新打开需求'; end if;
    if exists (select 1 from public.workflow_leases where team_id = p_team_id and record_key = p_key and expires_at > now() for update) then
      raise exception '[LEASE_ACTIVE] 其他窗口正在执行此任务';
    end if;
    begin v_old_json := v_old_body::jsonb; exception when others then v_old_json := null; end;
    update public.workflow_records set body = p_body, revision = revision + 1, schema_version = 1, updated_at = now()
     where team_id = p_team_id and record_key = p_key and revision = p_expected;
    v_rev := p_expected + 1;
  end if;
  perform private.workflow_check_protected(p_team_id, p_key, v_acc.o_req_id, v_old_json, v_json, 'draft', v_acc.o_actor_id, null);
  return jsonb_build_object('locked', false, 'revision', v_rev, 'body', '', 'serverNow', now());
end;
$$;

create or replace function public.workflow_lease_acquire(
  p_team_id bigint, p_key text, p_expected bigint, p_body text, p_job_id text, p_ttl_seconds integer default 90
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_acc record; v_json jsonb; v_old_json jsonb; v_old_body text; v_rev bigint; v_rows integer;
  v_ttl integer := least(greatest(coalesce(p_ttl_seconds, 90), 15), 300);
  v_job_id text := btrim(coalesce(p_job_id, ''));
  v_lease_id uuid := pg_catalog.gen_random_uuid();
  v_lease_token text := replace(pg_catalog.gen_random_uuid()::text, '-', '') || replace(pg_catalog.gen_random_uuid()::text, '-', '');
  v_expires timestamptz := now() + make_interval(secs => v_ttl);
begin
  select * into v_acc from private.workflow_resolve_access(p_team_id, p_key, true);
  if coalesce(p_expected, -1) < 0 then raise exception '[CAS_INVALID] expected 修订必须 >= 0'; end if;
  if v_job_id = '' or char_length(v_job_id) > 128 then raise exception '[INVALID_JOB] 任务 ID 无效'; end if;
  v_json := private.workflow_validate_body(p_team_id, p_key, v_acc.o_req_id, p_body);
  if coalesce(v_json->'job'->>'status', '') <> 'queued' or coalesce(v_json->'job'->>'id', '') <> v_job_id then
    raise exception '[INVALID_JOB] 领取租约时 job.status 必须为 queued 且 job.id 需匹配';
  end if;
  if p_expected = 0 then
    insert into public.workflow_records(team_id, record_key, requirement_id, revision, schema_version, body, updated_at)
    values (p_team_id, p_key, v_acc.o_req_id, 1, 1, p_body, now()) on conflict (team_id, record_key) do nothing;
    get diagnostics v_rows = row_count;
    if v_rows <> 1 then raise exception '[CAS_CONFLICT] 其他窗口已修改编排，请重新打开需求'; end if;
    v_old_json := null; v_rev := 1;
  else
    select body, revision into v_old_body, v_rev from public.workflow_records where team_id = p_team_id and record_key = p_key for update;
    if not found or v_rev <> p_expected then raise exception '[CAS_CONFLICT] 其他窗口已修改编排，请重新打开需求'; end if;
    if exists (select 1 from public.workflow_leases where team_id = p_team_id and record_key = p_key and expires_at > now() for update) then
      raise exception '[LEASE_ACTIVE] 其他窗口正在执行此任务';
    end if;
    begin v_old_json := v_old_body::jsonb; exception when others then v_old_json := null; end;
    update public.workflow_records set body = p_body, revision = revision + 1, schema_version = 1, updated_at = now()
     where team_id = p_team_id and record_key = p_key and revision = p_expected;
    v_rev := p_expected + 1;
  end if;
  perform private.workflow_check_protected(p_team_id, p_key, v_acc.o_req_id, v_old_json, v_json, 'leased', v_acc.o_actor_id, v_lease_id);
  insert into public.workflow_leases(team_id, record_key, owner, owner_user_id, owner_actor_id, lease_id, token_hash, job_id, acquired_at, renewed_at, expires_at)
  values (p_team_id, p_key, v_job_id, auth.uid(), v_acc.o_actor_id, v_lease_id, private.workflow_hash_token(v_lease_token), v_job_id, now(), now(), v_expires)
  on conflict (team_id, record_key) do update set
    owner = excluded.owner, owner_user_id = excluded.owner_user_id, owner_actor_id = excluded.owner_actor_id,
    lease_id = excluded.lease_id, token_hash = excluded.token_hash, job_id = excluded.job_id,
    acquired_at = excluded.acquired_at, renewed_at = excluded.renewed_at, expires_at = excluded.expires_at;
  return jsonb_build_object('locked', true, 'revision', v_rev, 'leaseId', v_lease_id, 'leaseToken', v_lease_token, 'expiresAt', v_expires, 'serverNow', now());
end;
$$;

create or replace function public.workflow_lease_renew(
  p_team_id bigint,
  p_key text,
  p_lease_id uuid,
  p_lease_token text,
  p_ttl_seconds integer default 90
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_acc record;
  v_lease public.workflow_leases;
  v_ttl integer := least(greatest(coalesce(p_ttl_seconds, 90), 15), 300);
  v_expires timestamptz := now() + make_interval(secs => v_ttl);
begin
  select * into v_acc from private.workflow_resolve_access(p_team_id, p_key, true);
  v_lease := private.workflow_verify_lease(p_team_id, p_key, p_lease_id, p_lease_token, true);
  update public.workflow_leases
     set expires_at = v_expires, renewed_at = now()
   where team_id = p_team_id and record_key = p_key and lease_id = v_lease.lease_id;
  return jsonb_build_object('locked', true, 'leaseId', v_lease.lease_id, 'expiresAt', v_expires, 'serverNow', now());
end;
$$;

create or replace function public.workflow_lease_commit(
  p_team_id bigint,
  p_key text,
  p_expected bigint,
  p_body text,
  p_lease_id uuid,
  p_lease_token text,
  p_action text,
  p_ttl_seconds integer default 90
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_acc record;
  v_lease public.workflow_leases;
  v_old_body text;
  v_old_json jsonb;
  v_json jsonb;
  v_rev bigint;
  v_job_status text;
  v_job_id text;
  v_ttl integer := least(greatest(coalesce(p_ttl_seconds, 90), 15), 300);
  v_expires timestamptz := now() + make_interval(secs => v_ttl);
begin
  select * into v_acc from private.workflow_resolve_access(p_team_id, p_key, true);
  if p_action not in ('save', 'complete', 'interrupt', 'release') then
    raise exception '[INVALID_ACTION] 不支持的租约提交动作';
  end if;
  select body, revision into v_old_body, v_rev
    from public.workflow_records
   where team_id = p_team_id and record_key = p_key
   for update;
  if not found then raise exception '[RECORD_NOT_FOUND] 编排记录不存在'; end if;
  v_lease := private.workflow_verify_lease(p_team_id, p_key, p_lease_id, p_lease_token, true);

  if p_action = 'release' and coalesce(p_body, '') = '' then
    delete from public.workflow_leases where team_id = p_team_id and record_key = p_key and lease_id = v_lease.lease_id;
    return jsonb_build_object('locked', false, 'revision', v_rev, 'leaseId', v_lease.lease_id, 'expiresAt', null, 'serverNow', now());
  end if;

  if v_rev <> p_expected then
    raise exception '[CAS_CONFLICT] 其他窗口已修改编排，请重新打开需求';
  end if;
  v_json := private.workflow_validate_body(p_team_id, p_key, v_acc.o_req_id, p_body);
  v_job_status := coalesce(v_json->'job'->>'status', '');
  v_job_id := coalesce(v_json->'job'->>'id', '');

  if p_action = 'save' and (v_job_status not in ('queued', 'running') or v_job_id <> v_lease.job_id) then
    raise exception '[INVALID_JOB_STATE] 运行中保存必须保持同一 job.id 且状态为 queued/running';
  elsif p_action = 'complete' and v_job_status <> '' then
    raise exception '[INVALID_JOB_STATE] 完成任务时必须清除 job 状态';
  elsif p_action = 'interrupt' and (v_job_status <> 'interrupted' or (v_job_id <> '' and v_job_id <> v_lease.job_id)) then
    raise exception '[INVALID_JOB_STATE] 主动中断时 job.status 必须为 interrupted';
  elsif p_action = 'release' and v_job_status in ('queued', 'running') then
    raise exception '[INVALID_JOB_STATE] 释放租约不能保留 queued/running 状态';
  end if;

  begin v_old_json := v_old_body::jsonb; exception when others then v_old_json := null; end;
  update public.workflow_records
     set body = p_body, revision = revision + 1, schema_version = 1, updated_at = now()
   where team_id = p_team_id and record_key = p_key and revision = p_expected;
  perform private.workflow_check_protected(p_team_id, p_key, v_acc.o_req_id, v_old_json, v_json, 'leased', v_acc.o_actor_id, v_lease.lease_id);

  if p_action = 'save' then
    update public.workflow_leases set expires_at = v_expires, renewed_at = now()
     where team_id = p_team_id and record_key = p_key and lease_id = v_lease.lease_id;
    return jsonb_build_object('locked', true, 'revision', v_rev + 1, 'leaseId', v_lease.lease_id, 'expiresAt', v_expires, 'serverNow', now());
  end if;
  delete from public.workflow_leases where team_id = p_team_id and record_key = p_key and lease_id = v_lease.lease_id;
  return jsonb_build_object('locked', false, 'revision', v_rev + 1, 'leaseId', v_lease.lease_id, 'expiresAt', null, 'serverNow', now());
end;
$$;

-- Hardened legacy wrapper: read/probe and unleased draft saves only; blocks all owner-based lease bypass.
create or replace function public.workflow_record_command(
  p_team_id bigint, p_key text, p_expected bigint, p_body text, p_owner text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if coalesce(p_owner, '') <> '' then
    raise exception '[LEASE_CREDENTIALS_REQUIRED] 租约操作必须使用独立凭据 RPC' using errcode = '42501';
  end if;
  if coalesce(p_body, '') = '' then
    return public.workflow_record_read(p_team_id, p_key, coalesce(p_expected, 0) < 0);
  end if;
  return public.workflow_draft_save(p_team_id, p_key, p_expected, p_body);
end;
$$;

revoke all on function
  public.workflow_record_read(bigint, text, boolean),
  public.workflow_draft_save(bigint, text, bigint, text),
  public.workflow_lease_acquire(bigint, text, bigint, text, text, integer),
  public.workflow_lease_renew(bigint, text, uuid, text, integer),
  public.workflow_lease_commit(bigint, text, bigint, text, uuid, text, text, integer),
  public.workflow_record_command(bigint, text, bigint, text, text)
from public, anon;

grant execute on function
  public.workflow_record_read(bigint, text, boolean),
  public.workflow_draft_save(bigint, text, bigint, text),
  public.workflow_lease_acquire(bigint, text, bigint, text, text, integer),
  public.workflow_lease_renew(bigint, text, uuid, text, integer),
  public.workflow_lease_commit(bigint, text, bigint, text, uuid, text, text, integer),
  public.workflow_record_command(bigint, text, bigint, text, text)
to authenticated;
