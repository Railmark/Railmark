-- Railmark 1.0.0 Slim Cloud Workflow Local Bridge: execution authorization, receipt roundtrip, and run history archives.

create or replace function public.workflow_execution_authorize(
  p_team_id bigint, p_requirement_id bigint, p_action text,
  p_snapshot text default null, p_handoff_revision integer default null,
  p_project_id bigint default null, p_group text default null, p_branch text default null,
  p_lease_id uuid default null, p_lease_token text default null,
  p_step_id text default null, p_run_id uuid default null
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_now timestamptz := clock_timestamp(); v_deny jsonb := jsonb_build_object('authorized', false, 'serverNow', v_now);
  v_action text := lower(btrim(coalesce(p_action, '')));
  v_phase text; v_mode text := 'readonly'; v_lease_req boolean := false; v_del_req boolean := false;
  v_actor_id bigint; v_req public.requirements; v_rec public.workflow_records;
  v_signoff jsonb := null; v_delivery jsonb := null; v_proj public.projects; v_del public.deliveries;
  v_lease_valid boolean := false; v_lease_exp timestamptz := null; v_auth_until timestamptz; v_left_ms bigint;
  v_key text := 'req:' || p_requirement_id::text; v_run jsonb; v_step jsonb; v_exp_actor bigint;
  v_exec public.team_actors; v_exec_id bigint; v_exec_kind text; v_freeze public.workflow_trusted_receipts; v_res jsonb;
begin
  if auth.uid() is null then return v_deny || jsonb_build_object('errorCode', 'UNAUTHENTICATED', 'message', '请先登录账号'); end if;
  if v_action in ('clarify', 'spec_review') then v_phase := 'pre_signoff';
  elsif v_action in ('locate', 'review') then v_phase := 'post_signoff';
  elsif v_action in ('edit', 'verify', 'recheck', 'commit_result') then
    v_phase := 'post_signoff'; v_mode := 'execute'; v_lease_req := true; v_del_req := v_action <> 'recheck';
  else return v_deny || jsonb_build_object('errorCode', 'INVALID_ACTION', 'message', '不支持的执行授权动作'); end if;

  v_actor_id := private.discussion_actor(p_team_id);
  if v_actor_id is null then return v_deny || jsonb_build_object('errorCode', 'TEAM_ACCESS_REVOKED', 'message', '非团队成员或权限已撤销'); end if;
  select * into v_req from public.requirements where team_id = p_team_id and id = p_requirement_id;
  if not found then return v_deny || jsonb_build_object('errorCode', 'REQUIREMENT_NOT_FOUND', 'message', '需求不存在或不属于当前团队'); end if;
  if v_req.state = 'canceled' then return v_deny || jsonb_build_object('errorCode', 'REQUIREMENT_CANCELED', 'message', '需求已取消，无法执行'); end if;
  if v_req.parent_id is not null and exists (select 1 from public.requirements p where p.team_id = p_team_id and p.id = v_req.parent_id and p.state = 'canceled') then
    return v_deny || jsonb_build_object('errorCode', 'PARENT_CANCELED', 'message', '父需求已取消，无法执行');
  end if;
  if v_req.version_id is not null and not exists (select 1 from public.versions v where v.team_id = p_team_id and v.id = v_req.version_id and v.state = 'open') then
    return v_deny || jsonb_build_object('errorCode', 'VERSION_RELEASED', 'message', '所属版本已发布冻结，无法执行');
  end if;

  if v_phase = 'pre_signoff' and p_snapshot is not null then
    begin if private.workflow_order_source(p_snapshot::jsonb) is distinct from private.workflow_order_source(private.split_source(p_team_id, p_requirement_id)) then raise data_exception; end if;
    exception when others then return v_deny || jsonb_build_object('errorCode', 'SNAPSHOT_MISMATCH', 'message', '草稿快照不是当前需求'); end;
  elsif v_phase = 'post_signoff' then
    v_signoff := private.workflow_check_signoff(p_team_id, p_requirement_id, p_handoff_revision, p_snapshot);
    if not coalesce((v_signoff->>'ok')::boolean, false) then
      return v_deny || jsonb_build_object('errorCode', v_signoff->>'errorCode', 'message', v_signoff->>'message', 'phase', v_phase, 'handoffRevision', v_signoff->'handoffRevision', 'handoffStatus', v_signoff->'handoffStatus');
    end if;
  end if;

  if v_del_req or p_project_id is not null or p_group is not null or p_branch is not null then
    if p_project_id is null or p_project_id <= 0 or coalesce(btrim(p_group), '') = '' or coalesce(btrim(p_branch), '') = '' then
      return v_deny || jsonb_build_object('errorCode', 'DELIVERY_TARGET_MISMATCH', 'message', '缺少有效的交付项目、分组或分支');
    end if;
    select * into v_proj from public.projects where team_id = p_team_id and id = p_project_id;
    select * into v_del from public.deliveries where team_id = p_team_id and requirement_id = p_requirement_id and project_id = p_project_id and group_name = btrim(p_group) and branch = btrim(p_branch);
    if v_proj.id is null or v_del.project_id is null then return v_deny || jsonb_build_object('errorCode', 'DELIVERY_TARGET_MISMATCH', 'message', '交付目标与需求当前绑定不一致'); end if;
    v_delivery := jsonb_build_object('projectId', v_proj.id, 'projectName', v_proj.name, 'canonicalRemote', v_proj.canonical_remote,
      'group', v_del.group_name, 'branch', v_del.branch, 'baseBranch', v_del.base_branch, 'pushTarget', v_del.push_target);
  end if;

  select * into v_rec from public.workflow_records where team_id = p_team_id and record_key = v_key;
  if v_lease_req or p_lease_id is not null or coalesce(p_lease_token, '') <> '' then
    if p_lease_id is null or coalesce(p_lease_token, '') = '' then return v_deny || jsonb_build_object('errorCode', 'LEASE_REQUIRED', 'message', '此操作需要有效的执行租约凭据'); end if;
    if v_rec.record_key is null then return v_deny || jsonb_build_object('errorCode', 'LEASE_NOT_FOUND', 'message', '任务执行租约不存在'); end if;
    begin perform private.workflow_verify_lease(v_rec, p_lease_id, p_lease_token); v_lease_valid := true; v_lease_exp := v_rec.lease_expires_at;
    exception when others then return v_deny || jsonb_build_object('errorCode', coalesce(substring(sqlerrm from '^\[([A-Z_]+)\]'), 'LEASE_CREDENTIAL_INVALID'), 'message', regexp_replace(sqlerrm, '^\[[A-Z_]+\]\s*', '')); end;
  end if;

  v_auth_until := least(v_now + interval '60 seconds', coalesce(v_lease_exp, v_now + interval '60 seconds'));
  v_res := jsonb_build_object('authorized', true, 'authzId', pg_catalog.gen_random_uuid(), 'teamId', p_team_id, 'requirementId', p_requirement_id,
    'recordKey', v_key, 'action', v_action, 'phase', v_phase, 'mode', v_mode, 'actorId', v_actor_id, 'userId', auth.uid(),
    'signoff', case when v_signoff is null then null else v_signoff - 'ok' end, 'delivery', v_delivery, 'leaseValid', v_lease_valid,
    'leaseRequired', v_lease_req, 'leaseId', case when v_lease_valid then v_rec.lease_id else null end, 'leaseExpiresAt', v_lease_exp, 'validUntil', v_auth_until);

  if v_rec.body is not null then begin v_run := v_rec.body::jsonb->'run'; exception when others then v_run := null; end; end if;
  if v_mode = 'execute' or v_run is not null or p_step_id is not null or p_run_id is not null then
    if v_run is null or v_run->>'runId' is null then return v_deny || jsonb_build_object('errorCode', 'STEP_MISMATCH', 'message', '缺少活动运行实例'); end if;
    if p_run_id is not null and p_run_id is distinct from (v_run->>'runId')::uuid then return v_deny || jsonb_build_object('errorCode', 'RUN_MISMATCH', 'message', '运行实例已变化'); end if;
    v_step := v_run#>'{plan,steps}'->coalesce((v_run->>'cursor')::integer, -1);
    if p_step_id is not null and p_step_id is distinct from v_step->>'id' then return v_deny || jsonb_build_object('errorCode', 'STEP_MISMATCH', 'message', '节点已变化'); end if;
    if v_step is null or (v_action = 'edit' and v_step->>'slot' <> 'coder') or (v_action = 'verify' and v_step->>'slot' <> 'tester')
       or (v_action = 'recheck' and v_step->>'slot' not in ('tester', 'review')) or (v_action = 'commit_result' and v_step->>'slot' not in ('coder', 'tester', 'review'))
       or (v_action = 'clarify' and v_step->>'slot' <> 'clarifier') or (v_action = 'spec_review' and v_step->>'slot' <> 'spec_reviewer') then
      return v_deny || jsonb_build_object('errorCode', 'STEP_MISMATCH', 'message', '当前运行节点不允许此操作');
    end if;
    if v_phase = 'post_signoff' then
      select * into v_freeze from public.workflow_trusted_receipts where team_id = p_team_id and record_key = v_key and run_id = (v_run->>'runId')::uuid and event_kind = 'freeze' order by id desc limit 1;
      if p_snapshot is null or not found or p_handoff_revision is distinct from v_freeze.handoff_revision
         or v_freeze.confirm_event_id is distinct from (v_signoff->>'confirmEventId')::bigint or v_freeze.signed_source_hash is distinct from v_signoff->>'sourceHash' then
        return v_deny || jsonb_build_object('errorCode', 'SIGNOFF_STALE', 'message', '未绑定当前运行与签署');
      end if;
    end if;
    v_exp_actor := coalesce((v_step->'targetActors'->>('["project",' || p_project_id || ',' || to_json(p_group)::text || ']'))::bigint, (v_step->>'actorId')::bigint);
    if v_exp_actor is null and v_action <> 'recheck' and v_step->>'slot' not in ('custom', 'review', 'freeze')
       and not exists (select 1 from public.team_actors a where a.team_id = p_team_id and a.kind = 'bot' and a.bot_config->>'slotKey' = v_step->>'slot') then
      v_exec_id := 0; v_exec_kind := 'builtin_bot';
    else
      select * into v_exec from public.team_actors where team_id = p_team_id and id = coalesce(v_exp_actor, v_actor_id) and enabled;
      if not found or (v_exec.kind = 'human' and not exists (select 1 from public.team_members where team_id = p_team_id and user_id = v_exec.user_id)) then
        return v_deny || jsonb_build_object('errorCode', 'ACTOR_MISMATCH', 'message', '团队成员不符合当前授权');
      end if;
      v_exec_id := v_exec.id; v_exec_kind := v_exec.kind;
    end if;
    if v_action = 'edit' and v_exec_kind = 'human' then return v_deny || jsonb_build_object('errorCode', 'ACTOR_MISMATCH', 'message', '人工节点不能调用自动改码'); end if;
    v_res := v_res || jsonb_build_object('runId', v_run->'runId', 'stepId', v_step->'id', 'executorActorId', v_exec_id, 'executorKind', v_exec_kind,
      'epoch', (select count(*) from jsonb_array_elements(coalesce(v_run->'log', '[]'::jsonb)) x where x->>'kind' in ('freeze', 'reject')),
      'round', (select 1 + count(*) from jsonb_array_elements(coalesce(v_run->'log', '[]'::jsonb)) x where x#>>'{step,id}' = v_step->>'id' and x->>'kind' in ('pass', 'proposal', 'reject')));
  end if;

  v_left_ms := floor(extract(epoch from (v_auth_until - clock_timestamp())) * 1000)::bigint;
  if v_left_ms <= 0 then return v_deny || jsonb_build_object('errorCode', 'LEASE_EXPIRED', 'message', '授权已过期'); end if;
  return v_res || jsonb_build_object('serverNow', clock_timestamp(), 'validForMs', v_left_ms);
end;
$$;

create or replace function public.workflow_receipt_record(
  p_team_id bigint, p_key text, p_event_kind text, p_step_id text, p_round integer,
  p_receipt jsonb, p_lease_id uuid default null, p_lease_token text default null
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_acc record; v_rec public.workflow_records; v_id bigint; v_lease_id uuid := null;
begin
  select * into v_acc from private.workflow_resolve_access(p_team_id, p_key, true);
  if v_acc.o_req_id is null then raise exception '[INVALID_KEY] 关键回执仅支持需求级记录'; end if;
  if p_event_kind not in ('delivery_product', 'verify_receipt', 'approval', 'review_decision') then raise exception '[INVALID_EVENT_KIND] 不支持的回执类型'; end if;
  select * into v_rec from public.workflow_records where team_id = p_team_id and record_key = p_key for update;
  if not found then raise exception '[RECORD_NOT_FOUND] 编排记录不存在'; end if;
  if p_event_kind in ('delivery_product', 'verify_receipt') then perform private.workflow_verify_lease(v_rec, p_lease_id, p_lease_token); v_lease_id := v_rec.lease_id; end if;
  insert into public.workflow_trusted_receipts(team_id, record_key, requirement_id, event_kind, step_id, round, actor_id, user_id,
    project_id, group_name, branch, artifact, digest, base_commit, status, lease_id)
  values (p_team_id, p_key, v_acc.o_req_id, p_event_kind, left(coalesce(btrim(p_step_id), p_event_kind), 128), greatest(coalesce(p_round, 1), 1),
    v_acc.o_actor_id, auth.uid(), nullif((p_receipt->>'projectId')::bigint, 0), nullif(btrim(coalesce(p_receipt->>'group', '')), ''),
    nullif(btrim(coalesce(p_receipt->>'branch', '')), ''), nullif(btrim(coalesce(p_receipt->>'artifact', '')), ''),
    nullif(btrim(coalesce(p_receipt->>'digest', '')), ''), nullif(btrim(coalesce(p_receipt->>'base', '')), ''),
    nullif(btrim(coalesce(p_receipt->>'status', '')), ''), v_lease_id) returning id into v_id;
  return jsonb_build_object('id', v_id, 'eventKind', p_event_kind, 'actorId', v_acc.o_actor_id, 'recordedAt', clock_timestamp());
end;
$$;

create or replace function public.workflow_current_receipts(p_team_id bigint, p_key text)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_acc record; v_run jsonb; v_s jsonb; v_ep integer; v_res jsonb;
begin
  select * into v_acc from private.workflow_resolve_access(p_team_id, p_key, false);
  select body::jsonb->'run' into v_run from public.workflow_records where team_id = p_team_id and record_key = p_key;
  if v_run->>'runId' is null or v_run->>'revision' is null then return '[]'::jsonb; end if;
  v_s := private.workflow_check_signoff(p_team_id, v_acc.o_req_id, (v_run->>'revision')::integer, v_run->>'snapshot');
  if not coalesce((v_s->>'ok')::boolean, false) then raise exception '[%] %', v_s->>'errorCode', v_s->>'message'; end if;
  select count(*)::integer into v_ep from jsonb_array_elements(coalesce(v_run->'log', '[]'::jsonb)) e where e->>'kind' in ('freeze', 'reject');
  select jsonb_agg(jsonb_build_object('id', id, 'eventKind', event_kind, 'teamId', team_id, 'recordKey', record_key, 'requirementId', requirement_id,
    'runId', run_id, 'confirmEventId', confirm_event_id, 'signedSourceHash', signed_source_hash, 'transportHash', transport_hash,
    'epoch', epoch, 'stepId', step_id, 'round', round, 'actorId', actor_id, 'userId', user_id, 'handoffRevision', handoff_revision,
    'projectId', project_id, 'groupName', group_name, 'branch', branch, 'artifact', artifact, 'digest', digest, 'baseCommit', base_commit, 'status', status) order by id)
    into v_res from public.workflow_trusted_receipts
   where team_id = p_team_id and record_key = p_key and run_id = (v_run->>'runId')::uuid
     and confirm_event_id = (v_s->>'confirmEventId')::bigint and signed_source_hash = v_s->>'signedSourceHash' and (event_kind = 'freeze' or epoch = v_ep);
  return coalesce(v_res, '[]'::jsonb);
end;
$$;

create or replace function public.workflow_history_import(p_team_id bigint, p_key text, p_body text)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_acc record; v_doc jsonb; v_fp text; v_row public.workflow_record_archives;
begin
  select * into v_acc from private.workflow_resolve_access(p_team_id, p_key, true);
  if v_acc.o_req_id is null then raise exception '[INVALID_KEY] 只支持需求档案'; end if;
  v_doc := private.workflow_guard_body(p_team_id, p_key, v_acc.o_req_id, p_body);
  if v_doc ? 'job' or (not v_doc ? 'run' and coalesce(v_doc->'previous', '[]'::jsonb) = '[]'::jsonb) or (v_doc->'run') ? 'runId'
     or exists (select 1 from jsonb_array_elements(coalesce(v_doc->'previous', '[]'::jsonb)) x where x ? 'runId') then
    raise exception '[INVALID_ARCHIVE] 历史档案不能携带活动任务或受信运行标识';
  end if;
  v_fp := private.workflow_hash(v_doc::text);
  insert into public.workflow_record_archives(team_id, record_key, requirement_id, kind, imported_by, content_hash, body)
  values (p_team_id, p_key, v_acc.o_req_id, 'archive', auth.uid(), v_fp, p_body) on conflict (team_id, record_key, kind, content_hash) do nothing returning * into v_row;
  if not found then select * into strict v_row from public.workflow_record_archives where team_id = p_team_id and record_key = p_key and kind = 'archive' and content_hash = v_fp; end if;
  return jsonb_build_object('archiveId', v_row.id, 'importedAt', v_row.imported_at);
end;
$$;

create or replace function public.workflow_history_read(p_team_id bigint, p_key text, p_before bigint default null, p_archive_id bigint default null)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_res jsonb;
begin
  perform private.workflow_resolve_access(p_team_id, p_key, false);
  if p_archive_id is not null then
    select jsonb_build_object('archiveId', id, 'importedAt', imported_at, 'body', body, 'trusted', false) into v_res
      from public.workflow_record_archives where team_id = p_team_id and record_key = p_key and kind = 'archive' and id = p_archive_id;
    if not found then raise exception '[ARCHIVE_NOT_FOUND] 找不到历史档案'; end if;
    return v_res;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('archiveId', id, 'importedAt', imported_at, 'trusted', false) order by id desc), '[]'::jsonb) into v_res
    from (select id, imported_at from public.workflow_record_archives where team_id = p_team_id and record_key = p_key and kind = 'archive' and (p_before is null or id < p_before) order by id desc limit 50) a;
  return v_res;
end;
$$;

create or replace function public.workflow_history_restart(p_team_id bigint, p_key text, p_expected bigint, p_body text)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_acc record; v_old public.workflow_records; v_old_json jsonb; v_doc jsonb;
begin
  select * into v_acc from private.workflow_resolve_access(p_team_id, p_key, true);
  if v_acc.o_req_id is null then raise exception '[INVALID_KEY] 只支持需求实例'; end if;
  if coalesce(p_expected, 0) <= 0 then raise exception '[CAS_INVALID] 缺少当前修订'; end if;
  select * into v_old from public.workflow_records where team_id = p_team_id and record_key = p_key for update;
  if not found or v_old.revision <> p_expected then raise exception '[CAS_CONFLICT] 记录已修改'; end if;
  if v_old.lease_expires_at is not null and v_old.lease_expires_at > clock_timestamp() then raise exception '[LEASE_ACTIVE] 活动任务尚未结束'; end if;
  begin v_old_json := v_old.body::jsonb; exception when others then v_old_json := null; end;
  if v_old_json#>>'{run,runId}' is not null or exists (select 1 from public.workflow_trusted_receipts where team_id = p_team_id and record_key = p_key) then
    raise exception '[ARCHIVE_NOT_LEGACY] 不能以历史接口重置受保护状态';
  end if;
  v_doc := private.workflow_guard_body(p_team_id, p_key, v_acc.o_req_id, p_body);
  if v_doc ?| array['job', 'previous', 'pending'] or not (v_doc ? 'run') then raise exception '[RUN_START_INVALID] 必须从独立的新运行开始'; end if;
  insert into public.workflow_record_archives(team_id, record_key, requirement_id, kind, imported_by, content_hash, body)
  values (p_team_id, p_key, v_acc.o_req_id, 'quarantine', auth.uid(), private.workflow_hash(v_old.revision::text || ':' || v_old.body), v_old.body) on conflict do nothing;
  update public.workflow_records set body = p_body, schema_version = 1, updated_at = clock_timestamp(), revision = revision + 1
   where team_id = p_team_id and record_key = p_key and revision = p_expected;
  return jsonb_build_object('revision', p_expected + 1, 'locked', false, 'body', '', 'serverNow', clock_timestamp());
end;
$$;

revoke all on function public.workflow_execution_authorize(bigint, bigint, text, text, integer, bigint, text, text, uuid, text, text, uuid),
  public.workflow_receipt_record(bigint, text, text, text, integer, jsonb, uuid, text), public.workflow_current_receipts(bigint, text),
  public.workflow_history_import(bigint, text, text), public.workflow_history_read(bigint, text, bigint, bigint),
  public.workflow_history_restart(bigint, text, bigint, text) from public, anon;
grant execute on function public.workflow_execution_authorize(bigint, bigint, text, text, integer, bigint, text, text, uuid, text, text, uuid),
  public.workflow_receipt_record(bigint, text, text, text, integer, jsonb, uuid, text), public.workflow_current_receipts(bigint, text),
  public.workflow_history_import(bigint, text, text), public.workflow_history_read(bigint, text, bigint, bigint),
  public.workflow_history_restart(bigint, text, bigint, text) to authenticated;
