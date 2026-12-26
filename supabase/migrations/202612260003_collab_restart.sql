-- Restart a signed collaboration with a new receipt namespace. The normal
-- draft RPC still owns the CAS write and rejects active workflow leases.
create function public.workflow_collab_restart(
  p_team_id bigint, p_key text, p_expected bigint, p_body text,
  p_session_revision bigint, p_signoff_revision integer, p_session_token text
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  access record;
  old_doc jsonb;
  doc jsonb;
  fresh jsonb;
  history jsonb;
  session_row public.collab_sessions;
  signoff jsonb;
  stage jsonb;
begin
  select * into access from private.workflow_resolve_access(p_team_id, p_key, true);
  if access.o_req_id is null or coalesce(p_expected, 0) <= 0 then
    raise exception '[CAS_INVALID] 重启需要已保存的需求运行';
  end if;
  select body::jsonb into old_doc from public.workflow_records
   where team_id = p_team_id and record_key = p_key and revision = p_expected for update;
  if not found then raise exception '[CAS_CONFLICT] 编排记录已修改'; end if;
  doc := private.workflow_guard_body(p_team_id, p_key, access.o_req_id, p_body);
  fresh := doc->'run';
  history := coalesce(old_doc->'previous', '[]'::jsonb) || jsonb_build_array(old_doc->'run');
  if old_doc#>>'{run,runId}' is null or doc->'previous' is distinct from history then
    raise exception '[RECEIPT_TAMPER] 必须完整保留当前运行和历史';
  end if;
  if doc ?| array['pending','job'] or doc->'policy' is distinct from '{}'::jsonb
    or fresh ? 'revision' or fresh->'cursor' is distinct from '0'::jsonb or fresh->'log' is distinct from '[]'::jsonb
    or fresh->>'snapshot' is null or fresh->>'snapshotHash' is null
    or fresh->>'runId' is null or fresh->>'collabSessionId' is null
    or exists (select 1 from jsonb_array_elements(history) h where h->>'runId' = fresh->>'runId')
    or exists (select 1 from public.workflow_trusted_receipts r where r.team_id = p_team_id
      and r.record_key = p_key and r.run_id = (fresh->>'runId')::uuid) then
    raise exception '[RUN_START_INVALID] 必须从独立的新运行开始';
  end if;
  select * into session_row from public.collab_sessions where team_id = p_team_id
    and id = fresh->>'collabSessionId' and requirement_id = access.o_req_id for update;
  if not found or session_row.revision is distinct from p_session_revision or
    session_row.lease_actor is distinct from access.o_actor_id or
    coalesce(session_row.lease_expires <= clock_timestamp(), true) or
    coalesce(length(p_session_token),0) < 32 or position(p_session_token in p_body)>0 or
    not exists (select 1 from private.collab_leases l where l.team_id = p_team_id and l.id = session_row.id
      and private.workflow_const_eq(l.token_hash, private.workflow_hash(p_session_token))) then
    raise exception '[LEASE_EXPIRED] 请重新核对协作版本和执行租约';
  end if;
  stage := session_row.snapshot->'stages'->((session_row.snapshot->>'stageIndex')::int);
  if session_row.snapshot->>'status' is distinct from 'running' or stage->>'slot' is distinct from 'coder'
    or session_row.snapshot->>'workflowId' is distinct from fresh#>>'{plan,workflow}'
    or not exists (select 1 from jsonb_array_elements(fresh#>'{plan,steps}') s
      where s->>'slot' = 'coder' and s->>'actorId' = stage->>'actorId') then
    raise exception '[STEP_MISMATCH] 当前协作与研发节点不匹配';
  end if;
  if coalesce(p_signoff_revision, 0) <= 0 then raise exception '[SIGNOFF_MISSING] 缺少签署版本'; end if;
  signoff := private.workflow_check_signoff(p_team_id, access.o_req_id, p_signoff_revision, fresh->>'snapshot');
  if not coalesce((signoff->>'ok')::boolean, false) then
    raise exception '[%] %', signoff->>'errorCode', signoff->>'message';
  end if;
  return public.workflow_draft_save(p_team_id, p_key, p_expected, p_body);
end;
$$;
revoke all on function public.workflow_collab_restart(bigint, text, bigint, text, bigint, integer, text) from public, anon;
grant execute on function public.workflow_collab_restart(bigint, text, bigint, text, bigint, integer, text) to authenticated;
