-- Railmark 1.0.0 Slim Cloud Workflow Ledger: tables, RLS, access/body guards, and signoff verification.

create table if not exists public.workflow_records (
  team_id bigint not null references public.teams(id) on delete cascade,
  record_key text not null,
  requirement_id bigint,
  revision bigint not null default 1 check (revision >= 1),
  schema_version integer not null default 0,
  body text not null check (octet_length(body) <= 4194304 and left(body, 1) = '{'),
  lease_id uuid, lease_token_hash text,
  lease_user_id uuid references auth.users(id) on delete set null,
  lease_actor_id bigint, lease_job_id text, lease_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (team_id, record_key),
  foreign key (team_id, requirement_id) references public.requirements(team_id, id) on delete cascade,
  foreign key (team_id, lease_actor_id) references public.team_actors(team_id, id) on delete set null (lease_actor_id),
  check (case when record_key ~ '^req:[1-9][0-9]*$' then requirement_id is not null and record_key = 'req:' || requirement_id::text
    else requirement_id is null and record_key like 'line:%' and char_length(record_key) between 6 and 1024 end)
);
create index if not exists workflow_records_team_req_idx on public.workflow_records (team_id, requirement_id) where requirement_id is not null;

create table if not exists public.workflow_record_archives (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.teams(id) on delete cascade,
  requirement_id bigint not null, record_key text not null,
  kind text not null default 'archive' check (kind in ('archive', 'quarantine')),
  imported_by uuid not null, imported_at timestamptz not null default clock_timestamp(),
  content_hash text not null, body text not null,
  unique (team_id, record_key, kind, content_hash),
  foreign key (team_id, requirement_id) references public.requirements(team_id, id) on delete cascade
);
create index if not exists workflow_record_archives_lookup_idx on public.workflow_record_archives (team_id, record_key, id desc) where kind = 'archive';

create table if not exists public.workflow_trusted_receipts (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.teams(id) on delete cascade,
  record_key text not null, requirement_id bigint, run_id uuid, confirm_event_id bigint,
  signed_source_hash text, transport_hash text, epoch integer,
  event_kind text not null check (event_kind in ('freeze','delivery_product','manual_delivery','verify_receipt','tester_pass','approval','review_decision','reject')),
  step_id text not null check (char_length(step_id) between 1 and 128),
  round integer not null check (round >= 1),
  actor_id bigint not null, user_id uuid not null, handoff_revision integer,
  project_id bigint, group_name text, branch text, artifact text, digest text, base_commit text, status text, lease_id uuid,
  recorded_at timestamptz not null default now(),
  foreign key (team_id, record_key) references public.workflow_records(team_id, record_key) on delete cascade,
  foreign key (team_id, requirement_id) references public.requirements(team_id, id) on delete cascade
);
create index if not exists workflow_trusted_receipts_run_idx on public.workflow_trusted_receipts (team_id, record_key, run_id, epoch, id desc);

alter table public.workflow_records enable row level security;
alter table public.workflow_record_archives enable row level security;
alter table public.workflow_trusted_receipts enable row level security;
revoke all on public.workflow_records, public.workflow_record_archives, public.workflow_trusted_receipts from public, anon, authenticated;

create or replace function private.workflow_receipt_immutable() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin raise exception '[RECEIPT_IMMUTABLE] 关键回执不可修改' using errcode = '42501'; end;
$$;
drop trigger if exists trg_workflow_receipt_immutable on public.workflow_trusted_receipts;
create trigger trg_workflow_receipt_immutable before update on public.workflow_trusted_receipts
  for each row execute function private.workflow_receipt_immutable();

create or replace function private.workflow_hash(p_val text) returns text
language sql immutable strict set search_path = pg_catalog as $$
  select encode(sha256(convert_to(p_val, 'UTF8')), 'hex');
$$;

create or replace function private.workflow_const_eq(p_a text, p_b text) returns boolean
language plpgsql immutable set search_path = pg_catalog as $$
declare v_len integer := octet_length(coalesce(p_a, '')); v_diff integer := 0; v_ba bytea; v_bb bytea; v_i integer;
begin
  if v_len = 0 or v_len <> octet_length(coalesce(p_b, '')) then return false; end if;
  v_ba := convert_to(p_a, 'UTF8'); v_bb := convert_to(p_b, 'UTF8');
  for v_i in 0..(v_len - 1) loop v_diff := v_diff | (get_byte(v_ba, v_i) # get_byte(v_bb, v_i)); end loop;
  return v_diff = 0;
end;
$$;

create or replace function private.workflow_emit(p_r public.workflow_trusted_receipts, p_kind text) returns void
language sql volatile set search_path = pg_catalog, public as $$
  insert into public.workflow_trusted_receipts(team_id, record_key, requirement_id, run_id, confirm_event_id,
    signed_source_hash, transport_hash, epoch, event_kind, step_id, round, actor_id, user_id, handoff_revision,
    project_id, group_name, branch, artifact, digest, base_commit, status, lease_id)
  values (p_r.team_id, p_r.record_key, p_r.requirement_id, p_r.run_id, p_r.confirm_event_id,
    p_r.signed_source_hash, p_r.transport_hash, p_r.epoch, p_kind, p_r.step_id, p_r.round, p_r.actor_id, p_r.user_id,
    p_r.handoff_revision, p_r.project_id, p_r.group_name, p_r.branch, p_r.artifact, p_r.digest, p_r.base_commit, p_r.status, p_r.lease_id);
$$;

create or replace function private.workflow_resolve_access(
  p_team_id bigint, p_key text, p_for_write boolean, out o_actor_id bigint, out o_req_id bigint
) returns record language plpgsql set search_path = pg_catalog, public as $$
declare v_req public.requirements;
begin
  if auth.uid() is null then raise exception '[UNAUTHENTICATED] 请先登录账号' using errcode = '42501'; end if;
  if p_for_write then perform 1 from public.teams where id = p_team_id for share; end if;
  o_actor_id := private.discussion_actor(p_team_id);
  if o_actor_id is null then raise exception '[TEAM_ACCESS_REVOKED] 非团队成员或权限已撤销' using errcode = '42501'; end if;
  if p_key ~ '^req:[1-9][0-9]*$' then
    begin o_req_id := substring(p_key from 5)::bigint;
    exception when numeric_value_out_of_range then raise exception '[INVALID_KEY] 无效需求编号'; end;
    if p_for_write then select * into v_req from public.requirements where team_id = p_team_id and id = o_req_id for share;
    else select * into v_req from public.requirements where team_id = p_team_id and id = o_req_id; end if;
    if not found then raise exception '[REQUIREMENT_NOT_FOUND] 需求不存在或不属于当前团队'; end if;
    if p_for_write then
      if v_req.state = 'canceled' then raise exception '[REQUIREMENT_CANCELED] 需求已取消，无法修改编排记录'; end if;
      if v_req.parent_id is not null and exists (select 1 from public.requirements p where p.team_id = p_team_id and p.id = v_req.parent_id and p.state = 'canceled') then
        raise exception '[PARENT_CANCELED] 父需求已取消，无法修改编排记录';
      end if;
      if v_req.version_id is not null then perform private.check_open(p_team_id, v_req.version_id); end if;
    end if;
  elsif p_key like 'line:%' and char_length(p_key) between 6 and 1024 then o_req_id := null;
  else raise exception '[INVALID_KEY] 无效编排配置'; end if;
end;
$$;

create or replace function private.workflow_scan_safe(p_doc jsonb, p_depth integer default 0) returns void
language plpgsql immutable set search_path = pg_catalog as $$
declare v_k text; v_lk text; v_v jsonb; v_s text;
begin
  if p_depth > 18 or p_doc is null then return; end if;
  if jsonb_typeof(p_doc) = 'object' then
    for v_k, v_v in select key, value from jsonb_each(p_doc) loop
      v_lk := lower(v_k);
      if v_lk in ('leasetoken','lease_token','leaseid','lease_id','tokenhash','token_hash','leasesecret','lease_secret',
        'servicerole','service_role','deviceconfig','device_config','privateconfig','private_config',
        'localpath','local_path','spacekey','space_key','gitscope','git_scope',
        'accesstoken','access_token','refreshtoken','refresh_token','apikey','api_key','privatekey','private_key') then
        raise exception '[FORBIDDEN_SECRET_FIELD] 云端记录包含禁止的秘密或私有字段';
      end if;
      if v_lk in ('directory', 'diff') and (jsonb_typeof(v_v) is distinct from 'string' or v_v #>> '{}' <> '') then
        raise exception '[FORBIDDEN_LOCAL_FIELD] 云端记录禁止保存本机目录或原始 Diff';
      elsif v_lk = 'directoryid' and (jsonb_typeof(v_v) is distinct from 'number' or (v_v::text)::numeric <> 0) then
        raise exception '[FORBIDDEN_LOCAL_FIELD] 云端记录 directoryId 必须为 0';
      elsif v_lk = 'path' and jsonb_typeof(v_v) = 'string' then
        v_s := v_v #>> '{}';
        if (p_doc ? 'projectName' and v_s <> '') or v_s ~ '(^[/~]|^[A-Za-z]:[\\/]|(^|/)\.\.(/|$))' then
          raise exception '[FORBIDDEN_LOCAL_FIELD] 云端记录禁止保存本机路径或越界路径';
        end if;
      end if;
      if jsonb_typeof(v_v) in ('object', 'array', 'string') then perform private.workflow_scan_safe(v_v, p_depth + 1); end if;
    end loop;
  elsif jsonb_typeof(p_doc) = 'array' then
    for v_v in select value from jsonb_array_elements(p_doc) loop perform private.workflow_scan_safe(v_v, p_depth + 1); end loop;
  elsif jsonb_typeof(p_doc) = 'string' then
    v_s := p_doc #>> '{}';
    if v_s ~* $re$(-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|\m(sk-|pk_live_|rk_live_|gh[pousr]_|github_pat_|glpat-|xox[baprs]-|AKIA|ASIA|AIza|eyJ)[A-Za-z0-9_.-]{10,}|\mbearer\s+[A-Za-z0-9._~+/=-]{8,}|[a-z]+://[^ /@:]+:[^ /@]+@)$re$
       or v_s ~* $re$(api[_-]?key|access[_-]?token|refresh[_-]?token|lease[_-]?(token|secret)|auth[_-]?token|private[_-]?key|password|passwd|authorization)["']?\s*[:=：]\s*["']?[a-z0-9_./+=-]{4,}$re$ then
      raise exception '[FORBIDDEN_SECRET_FIELD] 云端记录包含疑似密钥或令牌';
    end if;
    if v_s ~* $re$(file://|(^|[^a-z0-9._-])/(Users|home|private|var|tmp|Volumes|etc|root|mnt|opt)/[^[:space:]]+|[A-Z]:[\\/]|\\\\[A-Za-z0-9._-]+\\[A-Za-z0-9._$-]+)$re$
       or v_s ~ $re$(^|\n)\s*(diff --git \S+ \S+|@@ -[0-9]+|--- [ab]/|\+\+\+ [ab]/)$re$ then
      raise exception '[FORBIDDEN_LOCAL_FIELD] 云端记录包含本机绝对路径或原始 Diff';
    end if;
  end if;
end;
$$;

create or replace function private.workflow_guard_body(p_team_id bigint, p_key text, p_req_id bigint, p_body text) returns jsonb
language plpgsql immutable set search_path = pg_catalog as $$
declare v_json jsonb; v_run jsonb; v_job jsonb;
begin
  if p_body is null or octet_length(p_body) > 4194304 or left(p_body, 1) <> '{' then raise exception '[INVALID_BODY] 编排记录无效或超过 4 MiB'; end if;
  begin v_json := p_body::jsonb; exception when others then raise exception '[INVALID_BODY] 编排记录不是合法 JSON'; end;
  if jsonb_typeof(v_json) is distinct from 'object' then raise exception '[INVALID_BODY] 编排记录顶层必须为对象'; end if;
  if jsonb_typeof(v_json->'schemaVersion') is distinct from 'number' or (v_json->'schemaVersion')::text is distinct from '1' then raise exception '[INVALID_SCHEMA_VERSION] 仅支持 schemaVersion = 1'; end if;
  perform private.workflow_scan_safe(v_json, 0);
  if p_req_id is null then return v_json; end if;
  if jsonb_typeof(v_json->'policy') is distinct from 'object' then raise exception '[INVALID_BODY] 缺少必要字段 policy'; end if;
  if v_json ? 'run' and jsonb_typeof(v_json->'run') = 'object' then
    v_run := v_json->'run';
    if (v_run->'plan'->>'teamId')::bigint is distinct from p_team_id or (v_run->'plan'->>'requirementId')::bigint is distinct from p_req_id then
      raise exception '[CROSS_TEAM_RECORD] 编排记录归属团队或需求不匹配';
    end if;
    if v_run ? 'snapshotHash' and v_run->>'snapshotHash' is distinct from private.workflow_hash(coalesce(v_run->>'snapshot', '')) then
      raise exception '[SNAPSHOT_MISMATCH] 运行快照校验摘要不匹配';
    end if;
  end if;
  if v_json ? 'job' and jsonb_typeof(v_json->'job') <> 'null' then
    v_job := v_json->'job';
    if jsonb_typeof(v_job) is distinct from 'object' or coalesce(v_job->>'status', '') not in ('queued', 'running', 'interrupted') then
      raise exception '[INVALID_JOB] job 结构或状态无效';
    end if;
  end if;
  return v_json;
end;
$$;

create or replace function private.workflow_order_source(s jsonb) returns jsonb
language sql immutable strict set search_path = pg_catalog as $$
  select case when jsonb_typeof(s->'children') = 'array' then jsonb_set(s, '{children}',
    coalesce((select jsonb_agg(x order by (x->>'id')::bigint) from jsonb_array_elements(s->'children') x), '[]'::jsonb)) else s end;
$$;

create or replace function private.workflow_check_signoff(
  p_team_id bigint, p_req_id bigint, p_expected_rev integer default null, p_expected_snapshot text default null
) returns jsonb language plpgsql stable set search_path = pg_catalog, public as $$
declare v_last public.handoff_events; v_signed public.handoff_events; v_live jsonb; v_src jsonb; v_rev integer; v_signer bigint; v_digest text; v_deny jsonb := '{"ok":false}'::jsonb;
begin
  select * into v_last from public.handoff_events where team_id = p_team_id and requirement_id = p_req_id order by id desc limit 1;
  if not found then return v_deny || jsonb_build_object('errorCode', 'SIGNOFF_MISSING', 'message', '缺少产品签署'); end if;
  v_rev := (v_last.body->>'revision')::integer;
  v_deny := v_deny || jsonb_build_object('handoffRevision', v_rev, 'handoffStatus', v_last.body->>'status');
  if coalesce(v_last.body->>'status', '') not in ('confirmed', 'continued') then return v_deny || jsonb_build_object('errorCode', 'SIGNOFF_PENDING', 'message', '签署尚未完成'); end if;
  select * into v_signed from public.handoff_events where team_id = p_team_id and requirement_id = p_req_id and (body->>'revision')::integer = v_rev and body->>'action' = 'confirm' and body->>'status' = 'confirmed' order by id desc limit 1;
  if not found then return v_deny || jsonb_build_object('errorCode', 'SIGNOFF_MISSING', 'message', '缺少当前修订的产品签署事件'); end if;
  v_signer := (v_signed.body->>'actorId')::bigint;
  if v_signer is null or v_signer is distinct from (v_signed.body->>'productActorId')::bigint or exists (
    select 1 from jsonb_array_elements(coalesce(v_signed.body->'questions', '[]'::jsonb)) q where coalesce((q->>'required')::boolean, false) and (
      coalesce((q->>'needsRevision')::boolean, false) or q->>'answerState' is distinct from 'confirmed' or btrim(coalesce(q->>'answer', '')) = '' or (q->>'answerActorId')::bigint is distinct from v_signer)
  ) then return v_deny || jsonb_build_object('errorCode', 'SIGNOFF_INVALID_QUESTIONS', 'message', '签署人或必答项不符'); end if;
  if not exists (select 1 from public.team_actors a join public.team_members m using (team_id, user_id) where a.team_id = p_team_id and a.id = v_signer and a.kind = 'human' and a.enabled) then
    return v_deny || jsonb_build_object('errorCode', 'SIGNOFF_SIGNER_REVOKED', 'message', '签署人已离队或停用');
  end if;
  v_live := private.workflow_order_source(private.split_source(p_team_id, p_req_id)); v_src := private.workflow_order_source(v_signed.source);
  if v_src is distinct from v_live or private.workflow_order_source(v_last.source) is distinct from v_live then
    return v_deny || jsonb_build_object('errorCode', 'SIGNOFF_STALE', 'message', '需求或子需求内容已变更，需重新签署');
  end if;
  if p_expected_rev is not null and v_rev <> p_expected_rev then return v_deny || jsonb_build_object('errorCode', 'SIGNOFF_REVISION_MISMATCH', 'message', '签署修订不符'); end if;
  if p_expected_snapshot is not null then
    begin if private.workflow_order_source(p_expected_snapshot::jsonb) is distinct from v_src then raise data_exception; end if;
    exception when others then return v_deny || jsonb_build_object('errorCode', 'SNAPSHOT_MISMATCH', 'message', '执行快照与签署内容不符'); end;
  end if;
  v_digest := private.workflow_hash(v_src::text);
  return jsonb_build_object('ok', true, 'handoffRevision', v_rev, 'handoffStatus', v_last.body->>'status', 'confirmEventId', v_signed.id,
    'signerActorId', v_signer, 'signerActorName', coalesce(v_signed.body->>'actorName', ''), 'signedAt', v_signed.body->>'createdAt',
    'signedSourceHash', v_digest, 'sourceHash', v_digest, 'snapshotHash', private.workflow_hash(coalesce(v_signed.body->>'snapshot', v_signed.source::text)));
end;
$$;

revoke all on function private.workflow_receipt_immutable(), private.workflow_hash(text), private.workflow_const_eq(text, text),
  private.workflow_emit(public.workflow_trusted_receipts, text), private.workflow_resolve_access(bigint, text, boolean),
  private.workflow_scan_safe(jsonb, integer), private.workflow_guard_body(bigint, text, bigint, text),
  private.workflow_order_source(jsonb), private.workflow_check_signoff(bigint, bigint, integer, text)
from public, anon, authenticated;
