-- The state action carries the original requirement revision. The existing
-- workspace state command remains authoritative for permission and CAS.
alter function private.collab_plan(bigint,bigint,jsonb,jsonb) rename to collab_plan_before_state_binding;
create function private.collab_plan(t bigint, actor bigint, old jsonb, body jsonb)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare binding jsonb := body#>'{workflowSnapshot,stateBinding}';
begin
  if old is null and body#>'{workflowSnapshot,acceptanceHash}' is not null then
    if exists(select 1 from jsonb_array_elements(body->'stages') st where st->>'slot' in ('freeze','clarifier','coder','tester'))
      or not exists(select 1 from public.requirements r where r.team_id=t and r.id=(body->>'requirementId')::bigint
        and encode(sha256(convert_to(r.acceptance,'UTF8')),'hex')=body#>>'{workflowSnapshot,acceptanceHash}') then
      raise exception '[INVALID_SESSION] 验收标准已变化，请重新预览';
    end if;
    body := body #- '{workflowSnapshot,acceptanceHash}';
  end if;
  if old is null and binding is not null then
    if jsonb_typeof(binding)<>'object' or binding - array['revision','state']<>'{}'
      or not exists(select 1 from public.requirements r where r.team_id=t and r.id=(body->>'requirementId')::bigint
        and to_jsonb(r.revision)=binding->'revision' and to_jsonb(r.state)=binding->'state')
      or not exists(select 1 from jsonb_each(body#>'{workflowSnapshot,onPassStates}')) then
      raise exception '[INVALID_SESSION] 需求状态或修订已变化，请重新预览';
    end if;
    body := body #- '{workflowSnapshot,stateBinding}';
  end if;
  perform private.collab_plan_before_state_binding(t,actor,old,body);
end$$;
revoke all on function private.collab_plan(bigint,bigint,jsonb,jsonb) from public,anon,authenticated;
