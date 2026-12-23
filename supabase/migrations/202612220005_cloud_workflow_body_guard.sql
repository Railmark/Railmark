-- Phase 1-B-F2 (2/5): Authoritative signoff check and full DTO body validator.

create or replace function private.workflow_check_signoff(
  p_team_id bigint,
  p_req_id bigint,
  p_expected_rev integer default null,
  p_expected_snapshot text default null
) returns jsonb
language plpgsql
stable
set search_path = pg_catalog, public
as $$
declare
  v_last public.handoff_events;
  v_confirm public.handoff_events;
  v_live_source jsonb;
  v_snap_json jsonb;
  v_status text;
  v_rev integer;
  v_signer_id bigint;
  v_q jsonb;
  v_snap_text text;
begin
  select * into v_last
    from public.handoff_events
   where team_id = p_team_id and requirement_id = p_req_id
   order by id desc
   limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'errorCode', 'SIGNOFF_MISSING', 'message', '需求尚未提交产品确认');
  end if;

  v_status := coalesce(v_last.body->>'status', '');
  v_rev := coalesce((v_last.body->>'revision')::integer, 0);
  if v_status not in ('confirmed', 'continued') then
    return jsonb_build_object('ok', false, 'errorCode', 'SIGNOFF_PENDING', 'message', '当前交接状态未完成产品确认', 'handoffStatus', v_status, 'handoffRevision', v_rev);
  end if;

  select * into v_confirm
    from public.handoff_events
   where team_id = p_team_id
     and requirement_id = p_req_id
     and (body->>'revision')::integer = v_rev
     and body->>'action' = 'confirm'
     and body->>'status' = 'confirmed'
   order by id desc
   limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'errorCode', 'SIGNOFF_MISSING', 'message', '未找到当前修订对应的产品签署事件', 'handoffRevision', v_rev);
  end if;

  v_signer_id := (v_confirm.body->>'actorId')::bigint;
  if v_signer_id is null or v_signer_id is distinct from (v_confirm.body->>'productActorId')::bigint then
    return jsonb_build_object('ok', false, 'errorCode', 'SIGNOFF_INVALID_QUESTIONS', 'message', '签署人与指定产品负责人不一致');
  end if;

  if not exists (
    select 1
      from public.team_actors a
      join public.team_members m on m.team_id = a.team_id and m.user_id = a.user_id
     where a.team_id = p_team_id
       and a.id = v_signer_id
       and a.kind = 'human'
       and a.enabled
  ) then
    return jsonb_build_object('ok', false, 'errorCode', 'SIGNOFF_SIGNER_REVOKED', 'message', '签署产品负责人已离队或停用');
  end if;

  for v_q in select value from jsonb_array_elements(coalesce(v_confirm.body->'questions', '[]'::jsonb)) loop
    if coalesce((v_q->>'required')::boolean, false) then
      if coalesce((v_q->>'needsRevision')::boolean, false)
         or coalesce(v_q->>'answerState', '') <> 'confirmed'
         or btrim(coalesce(v_q->>'answer', '')) = ''
         or (v_q->>'answerActorId')::bigint is distinct from v_signer_id
      then
        return jsonb_build_object('ok', false, 'errorCode', 'SIGNOFF_INVALID_QUESTIONS', 'message', '必答澄清项未完成产品签署');
      end if;
    end if;
  end loop;

  v_live_source := private.split_source(p_team_id, p_req_id);
  if v_last.source is distinct from v_live_source or v_confirm.source is distinct from v_live_source then
    return jsonb_build_object('ok', false, 'errorCode', 'SIGNOFF_STALE', 'message', '需求标题、拆分、范围或验收条件已变更，需重新签署', 'handoffRevision', v_rev);
  end if;

  if p_expected_rev is not null and p_expected_rev <> v_rev then
    return jsonb_build_object('ok', false, 'errorCode', 'SIGNOFF_REVISION_MISMATCH', 'message', '确认修订已变化，请刷新核对', 'handoffRevision', v_rev);
  end if;

  v_snap_text := coalesce(v_confirm.body->>'snapshot', v_confirm.source::text);
  if p_expected_snapshot is not null then
    begin
      v_snap_json := p_expected_snapshot::jsonb;
    exception when others then
      return jsonb_build_object('ok', false, 'errorCode', 'SNAPSHOT_MISMATCH', 'message', '快照 JSON 无效');
    end;
    if jsonb_typeof(v_snap_json) is distinct from 'object' or v_snap_json is distinct from v_confirm.source then
      return jsonb_build_object('ok', false, 'errorCode', 'SNAPSHOT_MISMATCH', 'message', '执行快照与服务端签署快照不一致', 'handoffRevision', v_rev);
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'handoffRevision', v_rev,
    'handoffStatus', v_status,
    'signerActorId', v_signer_id,
    'signerActorName', coalesce(v_confirm.body->>'actorName', ''),
    'signedAt', v_confirm.body->>'createdAt',
    'confirmEventId', v_confirm.id,
    'snapshot', v_snap_text,
    'snapshotHash', encode(sha256(convert_to(v_snap_text, 'UTF8')), 'hex'),
    'sourceHash', encode(sha256(convert_to(v_confirm.source::text, 'UTF8')), 'hex')
  );
end;
$$;
revoke all on function private.workflow_check_signoff(bigint, bigint, integer, text) from public, anon, authenticated;

create or replace function private.workflow_validate_run(p_run jsonb, p_team_id bigint, p_req_id bigint)
returns void
language plpgsql immutable set search_path = pg_catalog as $$
declare
  v_plan jsonb := p_run->'plan'; v_steps jsonb; v_log jsonb; v_snap jsonb;
  v_cursor integer; v_step_count integer; v_target jsonb; v_entry jsonb; v_result jsonb;
begin
  if jsonb_typeof(p_run) is distinct from 'object' then raise exception '[INVALID_RUN] 运行记录结构无效'; end if;
  v_steps := v_plan->'steps'; v_log := p_run->'log';
  if jsonb_typeof(v_plan) is distinct from 'object' or jsonb_typeof(v_steps) is distinct from 'array' or jsonb_typeof(v_log) is distinct from 'array'
     or jsonb_typeof(p_run->'snapshot') is distinct from 'string' or jsonb_typeof(p_run->'cursor') is distinct from 'number' then
    raise exception '[INVALID_RUN] 运行记录缺少必要字段';
  end if;
  v_step_count := jsonb_array_length(v_steps);
  if v_step_count < 1 or v_step_count > 200 or jsonb_array_length(v_log) > 2000 then
    raise exception '[INVALID_RUN] 步骤或日志数量超出上限';
  end if;
  v_cursor := (p_run->>'cursor')::integer;
  if v_cursor < 0 or v_cursor > v_step_count then raise exception '[INVALID_RUN] 游标越界'; end if;
  if (v_plan->>'teamId')::bigint is distinct from p_team_id or (v_plan->>'requirementId')::bigint is distinct from p_req_id then
    raise exception '[CROSS_TEAM_RECORD] 编排记录归属团队或需求不匹配';
  end if;
  if v_plan ? 'targets' and jsonb_typeof(v_plan->'targets') is distinct from 'null' then
    if jsonb_typeof(v_plan->'targets') is distinct from 'array' or jsonb_array_length(v_plan->'targets') > 50 then
      raise exception '[INVALID_TARGET] targets 必须为数组且不超过 50 项';
    end if;
    for v_target in select value from jsonb_array_elements(v_plan->'targets') loop
      perform private.workflow_validate_target(v_target);
    end loop;
  end if;
  begin v_snap := (p_run->>'snapshot')::jsonb; exception when others then raise exception '[INVALID_SNAPSHOT] 快照不是合法 JSON'; end;
  if jsonb_typeof(v_snap) is distinct from 'object' or jsonb_typeof(v_snap->'acceptance') is distinct from 'string' or jsonb_typeof(v_snap->'children') is distinct from 'array' then
    raise exception '[INVALID_SNAPSHOT] 快照缺少 acceptance 或 children';
  end if;
  for v_entry in select value from jsonb_array_elements(v_log) loop
    if jsonb_typeof(v_entry) is distinct from 'object' or jsonb_typeof(v_entry->'step') is distinct from 'object'
       or jsonb_typeof(v_entry->'round') is distinct from 'number' or coalesce((v_entry->>'round')::integer, 0) < 1
       or jsonb_typeof(v_entry->'at') is distinct from 'string' or jsonb_typeof(v_entry->'by') is distinct from 'string'
       or jsonb_typeof(v_entry->'text') is distinct from 'string'
       or coalesce(v_entry->>'kind', '') not in ('transfer','proposal','edit','verify','draft','pass','reject','freeze','error') then
      raise exception '[INVALID_LOG_ENTRY] 运行日志条目结构无效';
    end if;
    if v_entry ? 'check' and jsonb_typeof(v_entry->'check') is distinct from 'null' then
      perform private.workflow_validate_check(v_entry->'check');
    end if;
    if v_entry ? 'product' and jsonb_typeof(v_entry->'product') is distinct from 'null' then
      perform private.workflow_validate_target(v_entry->'product'->'target');
      v_result := v_entry->'product'->'result';
      if jsonb_typeof(v_result) is distinct from 'object' or coalesce(v_result->>'directory', '') <> '' then
        raise exception '[FORBIDDEN_LOCAL_FIELD] 云端记录禁止保存原始交付目录';
      end if;
      if jsonb_typeof(v_result->'artifact') is distinct from 'string' or jsonb_typeof(v_result->'digest') is distinct from 'string'
         or jsonb_typeof(v_result->'branch') is distinct from 'string' or jsonb_typeof(v_result->'baseCommit') is distinct from 'string'
         or jsonb_typeof(v_result->'changes') is distinct from 'array' then
        raise exception '[INVALID_PRODUCT] 交付产物缺少必要字段';
      end if;
      if v_entry->'product' ? 'check' and jsonb_typeof(v_entry->'product'->'check') is distinct from 'null' then
        perform private.workflow_validate_check(v_entry->'product'->'check');
      end if;
    end if;
  end loop;
end;
$$;
revoke all on function private.workflow_validate_run(jsonb, bigint, bigint) from public, anon, authenticated;

create or replace function private.workflow_validate_body(
  p_team_id bigint,
  p_key text,
  p_req_id bigint,
  p_body text
) returns jsonb
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  v_json jsonb;
  v_key text;
  v_prev_item jsonb;
  v_job jsonb;
  v_pending jsonb;
begin
  if p_body is null or octet_length(p_body) > 4194304 or left(p_body, 1) <> '{' then
    raise exception '[INVALID_BODY] 编排记录无效或超过 4 MiB';
  end if;
  begin
    v_json := p_body::jsonb;
  exception when others then
    raise exception '[INVALID_BODY] 编排记录不是合法 JSON';
  end;
  if jsonb_typeof(v_json) is distinct from 'object' then
    raise exception '[INVALID_BODY] 编排记录顶层必须为 JSON 对象';
  end if;
  if jsonb_typeof(v_json->'schemaVersion') is distinct from 'number' or (v_json->'schemaVersion')::text is distinct from '1' then
    raise exception '[INVALID_SCHEMA_VERSION] 仅支持 schemaVersion = 1';
  end if;
  if private.workflow_has_forbidden_key(v_json) then
    raise exception '[FORBIDDEN_SECRET_FIELD] 云端记录包含禁止的本机或秘密字段';
  end if;

  if p_req_id is null and p_key like 'line:%' then
    for v_key in select jsonb_object_keys(v_json) loop
      if v_key not in ('schemaVersion','workflow','actorIds','bindings','experts','parallel','capabilities','targetActors','approvals') then
        raise exception '[INVALID_KEY] 业务线默认配置包含非法字段: %', v_key;
      end if;
    end loop;
    return v_json;
  end if;

  for v_key in select jsonb_object_keys(v_json) loop
    if v_key not in ('schemaVersion', 'policy', 'run', 'previous', 'pending', 'job') then
      raise exception '[INVALID_KEY] 编排记录包含非法顶层字段: %', v_key;
    end if;
  end loop;
  if jsonb_typeof(v_json->'policy') is distinct from 'object' then
    raise exception '[INVALID_BODY] 缺少必要字段 policy';
  end if;
  if v_json ? 'run' and jsonb_typeof(v_json->'run') is distinct from 'null' then
    perform private.workflow_validate_run(v_json->'run', p_team_id, p_req_id);
  end if;
  if v_json ? 'previous' and jsonb_typeof(v_json->'previous') is distinct from 'null' then
    if jsonb_typeof(v_json->'previous') is distinct from 'array' or jsonb_array_length(v_json->'previous') > 50 then
      raise exception '[INVALID_BODY] previous 必须为数组且不超过 50 项';
    end if;
    for v_prev_item in select value from jsonb_array_elements(v_json->'previous') loop
      perform private.workflow_validate_run(v_prev_item, p_team_id, p_req_id);
    end loop;
  end if;
  if v_json ? 'pending' and jsonb_typeof(v_json->'pending') is distinct from 'null' then
    v_pending := v_json->'pending';
    if jsonb_typeof(v_pending) is distinct from 'object' or jsonb_typeof(v_pending->'text') is distinct from 'string'
       or jsonb_typeof(v_pending->'evidence') is distinct from 'object'
       or jsonb_typeof(v_pending->'resolutions') is distinct from 'object' then
      raise exception '[INVALID_BODY] pending 结构无效';
    end if;
  end if;
  if v_json ? 'job' and jsonb_typeof(v_json->'job') is distinct from 'null' then
    v_job := v_json->'job';
    if jsonb_typeof(v_job) is distinct from 'object' or jsonb_typeof(v_job->'label') is distinct from 'string'
       or jsonb_typeof(v_job->'at') is distinct from 'string'
       or coalesce(v_job->>'status', '') not in ('queued', 'running', 'interrupted') then
      raise exception '[INVALID_JOB] job 结构或状态无效';
    end if;
    if v_job ? 'id' and (jsonb_typeof(v_job->'id') is distinct from 'string' or char_length(v_job->>'id') > 128) then
      raise exception '[INVALID_JOB] job.id 无效';
    end if;
    if v_job ? 'leaseId' or v_job ? 'lease_id' then
      raise exception '[FORBIDDEN_SECRET_FIELD] job 不得携带租约实例标识';
    end if;
  end if;
  return v_json;
end;
$$;
revoke all on function private.workflow_validate_body(bigint, text, bigint, text) from public, anon, authenticated;
