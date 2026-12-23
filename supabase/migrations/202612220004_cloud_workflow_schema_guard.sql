-- Phase 1-B-F2 (1/3): Hardened lease identity columns, trusted receipt table, and strict DTO validation.
-- Forward migration preserving historical workflow_records and avoiding plaintext secrets.

alter table public.workflow_records
  add column if not exists schema_version integer not null default 0;

alter table public.workflow_records
  drop constraint if exists workflow_records_body_envelope_chk;
alter table public.workflow_records
  add constraint workflow_records_body_envelope_chk
  check (octet_length(body) <= 4194304 and left(body, 1) = '{') not valid;

-- Upgrade workflow_leases to bind real auth.uid() owner + opaque lease instance + SHA-256 token hash.
alter table public.workflow_leases
  add column if not exists owner_user_id uuid references auth.users(id) on delete set null,
  add column if not exists owner_actor_id bigint,
  add column if not exists lease_id uuid not null default pg_catalog.gen_random_uuid(),
  add column if not exists token_hash text not null default '',
  add column if not exists job_id text not null default '',
  add column if not exists acquired_at timestamptz not null default now(),
  add column if not exists renewed_at timestamptz not null default now();

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'workflow_leases_owner_actor_fkey'
      and conrelid = 'public.workflow_leases'::regclass
  ) then
    alter table public.workflow_leases
      add constraint workflow_leases_owner_actor_fkey
      foreign key (team_id, owner_actor_id)
      references public.team_actors(team_id, id)
      on delete set null (owner_actor_id);
  end if;
end;
$$;

-- Never expose workflow_leases rows (job IDs, owner UUIDs, token hashes) via direct table SELECT.
drop policy if exists workflow_leases_select on public.workflow_leases;
revoke all on public.workflow_leases from public, anon, authenticated;

-- Dedicated append-only table for server-verified critical receipts (freezes, products, checks, approvals).
create table if not exists public.workflow_trusted_receipts (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.teams(id) on delete cascade,
  record_key text not null,
  requirement_id bigint,
  event_kind text not null check (event_kind in ('freeze', 'delivery_product', 'verify_receipt', 'approval', 'review_decision')),
  step_id text not null check (char_length(step_id) between 1 and 128),
  round integer not null check (round >= 1),
  actor_id bigint not null,
  user_id uuid not null,
  handoff_revision integer,
  snapshot_hash text,
  project_id bigint,
  group_name text,
  branch text,
  artifact text,
  digest text,
  base_commit text,
  status text,
  lease_id uuid,
  receipt_json jsonb not null default '{}'::jsonb,
  recorded_at timestamptz not null default now(),
  foreign key (team_id, record_key) references public.workflow_records(team_id, record_key) on delete cascade,
  foreign key (team_id, requirement_id) references public.requirements(team_id, id) on delete cascade
);

create index if not exists workflow_trusted_receipts_lookup_idx
  on public.workflow_trusted_receipts (team_id, record_key, event_kind, id desc);

create index if not exists workflow_trusted_receipts_artifact_idx
  on public.workflow_trusted_receipts (team_id, record_key, artifact)
  where artifact is not null;

alter table public.workflow_trusted_receipts enable row level security;
revoke all on public.workflow_trusted_receipts from public, anon, authenticated;
grant select on public.workflow_trusted_receipts to authenticated;

drop policy if exists workflow_trusted_receipts_select on public.workflow_trusted_receipts;
create policy workflow_trusted_receipts_select on public.workflow_trusted_receipts
  for select to authenticated
  using (private.discussion_actor(team_id) is not null);

-- Prevent in-place mutation of server-issued receipts (DELETE remains allowed for ON DELETE CASCADE).
create or replace function private.workflow_receipt_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception '[RECEIPT_IMMUTABLE] 关键回执不可修改' using errcode = '42501';
end;
$$;
revoke all on function private.workflow_receipt_immutable() from public, anon, authenticated;

drop trigger if exists trg_workflow_receipt_immutable on public.workflow_trusted_receipts;
create trigger trg_workflow_receipt_immutable
  before update on public.workflow_trusted_receipts
  for each row execute function private.workflow_receipt_immutable();

-- Hash opaque lease credential with built-in SHA-256 (no pgcrypto dependency).
create or replace function private.workflow_hash_token(p_token text)
returns text
language sql
immutable
strict
set search_path = pg_catalog
as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;
revoke all on function private.workflow_hash_token(text) from public, anon, authenticated;

-- Fixed-length byte comparison to reduce timing variance when checking token hashes.
create or replace function private.workflow_const_eq(p_a text, p_b text)
returns boolean
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  v_len_a integer := octet_length(coalesce(p_a, ''));
  v_len_b integer := octet_length(coalesce(p_b, ''));
  v_diff integer := 0;
  v_i integer;
  v_ba bytea;
  v_bb bytea;
begin
  if v_len_a = 0 or v_len_a <> v_len_b then
    return false;
  end if;
  v_ba := convert_to(p_a, 'UTF8');
  v_bb := convert_to(p_b, 'UTF8');
  for v_i in 0..(v_len_a - 1) loop
    v_diff := v_diff | (get_byte(v_ba, v_i) # get_byte(v_bb, v_i));
  end loop;
  return v_diff = 0;
end;
$$;
revoke all on function private.workflow_const_eq(text, text) from public, anon, authenticated;

-- Reject secret / machine-private key names in structural JSON objects.
create or replace function private.workflow_has_forbidden_key(p_doc jsonb, p_depth integer default 0)
returns boolean
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  v_key text;
  v_val jsonb;
  v_elem jsonb;
begin
  if p_depth > 16 or p_doc is null then
    return false;
  end if;
  if jsonb_typeof(p_doc) = 'object' then
    for v_key, v_val in select key, value from jsonb_each(p_doc) loop
      if lower(v_key) in (
        'leasetoken', 'lease_token', 'tokenhash', 'token_hash', 'leasesecret', 'lease_secret',
        'servicerole', 'service_role', 'deviceconfig', 'device_config', 'privateconfig', 'private_config',
        'localpath', 'local_path', 'spacekey', 'space_key', 'gitscope', 'git_scope',
        'accesstoken', 'access_token', 'refreshtoken', 'refresh_token'
      ) then
        return true;
      end if;
      -- Free-text user maps hold string values keyed by clause ID or repo name; skip deeper key checks on pure string maps.
      if v_key in ('evidence', 'resolutions', 'contracts') and jsonb_typeof(v_val) = 'object' then
        continue;
      end if;
      if jsonb_typeof(v_val) in ('object', 'array') and private.workflow_has_forbidden_key(v_val, p_depth + 1) then
        return true;
      end if;
    end loop;
  elsif jsonb_typeof(p_doc) = 'array' then
    for v_elem in select value from jsonb_array_elements(p_doc) loop
      if jsonb_typeof(v_elem) in ('object', 'array') and private.workflow_has_forbidden_key(v_elem, p_depth + 1) then
        return true;
      end if;
    end loop;
  end if;
  return false;
end;
$$;
revoke all on function private.workflow_has_forbidden_key(jsonb, integer) from public, anon, authenticated;

-- Validate cloud Target DTO (must zero directoryId, forbid local path field).
create or replace function private.workflow_validate_target(p_target jsonb)
returns void
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  v_dir_id jsonb;
  v_proj_id jsonb;
  v_group text;
begin
  if jsonb_typeof(p_target) is distinct from 'object' then
    raise exception '[INVALID_TARGET] 交付目标结构无效';
  end if;
  if p_target ? 'path' and coalesce(p_target->>'path', '') <> '' then
    raise exception '[FORBIDDEN_LOCAL_FIELD] 云端记录禁止保存本机仓库路径';
  end if;
  v_dir_id := p_target->'directoryId';
  if v_dir_id is not null and (jsonb_typeof(v_dir_id) is distinct from 'number' or (v_dir_id::text)::numeric <> 0) then
    raise exception '[FORBIDDEN_LOCAL_FIELD] 云端记录 directoryId 必须为 0';
  end if;
  if p_target ? 'projectId' and jsonb_typeof(p_target->'projectId') is distinct from 'null' then
    v_proj_id := p_target->'projectId';
    if jsonb_typeof(v_proj_id) is distinct from 'number' or (v_proj_id::text)::numeric <= 0 or trunc((v_proj_id::text)::numeric) <> (v_proj_id::text)::numeric then
      raise exception '[INVALID_TARGET] projectId 必须为正整数';
    end if;
  end if;
  if jsonb_typeof(p_target->'projectName') is distinct from 'string' or jsonb_typeof(p_target->'branch') is distinct from 'string'
     or jsonb_typeof(p_target->'group') is distinct from 'string' then
    raise exception '[INVALID_TARGET] 交付目标缺少 projectName/branch/group';
  end if;
  v_group := p_target->>'group';
  if v_group <> '' and (v_group like '%..%' or v_group like '/%' or v_group like '%\%') then
    raise exception '[INVALID_TARGET] 交付分组名称非法';
  end if;
end;
$$;
revoke all on function private.workflow_validate_target(jsonb) from public, anon, authenticated;

-- Validate sanitized Verification receipt DTO (raw diff must be empty).
create or replace function private.workflow_validate_check(p_check jsonb)
returns void
language plpgsql
immutable
set search_path = pg_catalog
as $$
begin
  if jsonb_typeof(p_check) is distinct from 'object' then
    raise exception '[INVALID_CHECK] 验证回执结构无效';
  end if;
  if coalesce(p_check->>'diff', '') <> '' then
    raise exception '[FORBIDDEN_LOCAL_FIELD] 云端记录禁止保存原始 Diff';
  end if;
  if jsonb_typeof(p_check->'artifact') is distinct from 'string'
     or jsonb_typeof(p_check->'digest') is distinct from 'string'
     or jsonb_typeof(p_check->'base') is distinct from 'string'
     or jsonb_typeof(p_check->'report') is distinct from 'string'
     or coalesce(p_check->>'status', '') not in ('passed', 'failed', 'manual') then
    raise exception '[INVALID_CHECK] 验证回执缺少必要字段或状态非法';
  end if;
end;
$$;
revoke all on function private.workflow_validate_check(jsonb) from public, anon, authenticated;

