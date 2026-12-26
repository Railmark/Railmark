-- A comment can amend the baseline while a later stage is paused. Only that
-- revision can send the session directly back to its configured red team.
create function private.collab_revisiting(old jsonb, body jsonb, actor bigint)
returns boolean language sql immutable set search_path=pg_catalog as $$
  select coalesce(body->>'status'='running' and not body ? 'gate'
    and body->'stages'->((body->>'stageIndex')::int)->>'slot'='spec_reviewer'
    and (body->>'stageIndex')::int <= (old->>'stageIndex')::int
    and jsonb_array_length(body->'docs')=jsonb_array_length(old->'docs')+1
    and body#>>'{docs,-1,kind}'='requirement'
    and body#>>'{messages,-2,type}'='summary'
    and body#>>'{messages,-2,commentIndex}' is not null
    and body#>>'{messages,-2,docId}'=body#>>'{docs,-1,id}'
    and body#>>'{messages,-1,type}'='human'
    and body#>>'{messages,-1,actorId}'=actor::text
    and body#>>'{messages,-1,returnTo}'=body->>'stageIndex',false)
$$;
revoke all on function private.collab_revisiting(jsonb,jsonb,bigint) from public,anon,authenticated;

create function private.collab_report_current(body jsonb, report jsonb)
returns boolean language sql stable set search_path=pg_catalog as $$
  select report is not null and coalesce(report->>'retestRequired','false')='false'
    and not exists (
      select 1 from (select v from jsonb_array_elements(body->'docs') with ordinality d(v,n)
        where v->>'kind'='requirement' order by n desc limit 1) baseline
      join public.requirements r on r.id=(body->>'requirementId')::bigint
      where baseline.v ? 'sourceAcceptanceHash' and baseline.v->>'sourceAcceptanceHash'
        is distinct from encode(sha256(convert_to(r.acceptance,'UTF8')),'hex'))
    and report->>'requirementDocId' is not distinct from
      (select v->>'id' from jsonb_array_elements(body->'docs') with ordinality d(v,n)
        where v->>'kind'='requirement' order by n desc limit 1)
    and report->>'planDocId' is not distinct from
      (select v->>'id' from jsonb_array_elements(body->'docs') with ordinality d(v,n)
        where v->>'kind'='plan' order by n desc limit 1)
    and report->>'requirementRevision' is not distinct from
      (select revision::text from public.requirements where id=(body->>'requirementId')::bigint)
$$;
revoke all on function private.collab_report_current(jsonb,jsonb) from public,anon,authenticated;

create function private.collab_evidence_complete(value text, targets int)
returns boolean language plpgsql immutable set search_path=pg_catalog as $$
declare
  parts text[]; matches text[]; i int := 0;
  numbered text := '^\[([0-9]+)\][ \t]*';
begin
  value := regexp_replace(value,'^[[:space:]]+|[[:space:]]+$','','g');
  if coalesce(value,'')='' then return false; end if;
  if targets<=1 then return true; end if;
  parts := regexp_split_to_array(value, numbered, 'n');
  if parts[1]<>'' or cardinality(parts)<>targets+1 then return false; end if;
  for matches in select regexp_matches(value, numbered, 'gn') loop
    i := i+1;
    if matches[1]<>i::text or parts[i+1] !~ '[^[:space:]]' then return false; end if;
  end loop;
  return i=targets;
end$$;
revoke all on function private.collab_evidence_complete(text,int) from public,anon,authenticated;

create function private.collab_verify_decision(old jsonb, body jsonb, report jsonb)
returns void language plpgsql set search_path=pg_catalog as $$
declare
  gate jsonb := old->'gate';
  prev int := (old->>'stageIndex')::int;
  stage int := (body->>'stageIndex')::int;
  note jsonb := body->'messages'->-1;
  prefix text := E'人工核验依据（未计入自动实测）\n';
  targets int;
begin
  if gate ? 'verification' then
    if body->'gate'=gate or private.collab_revisiting(old,body,(gate->>'ownerActorId')::bigint) then return; end if;
    if body ? 'gate' or body->>'status' is distinct from 'running' or body->'docs' is distinct from old->'docs'
      or jsonb_array_length(body->'messages') <> jsonb_array_length(old->'messages')+1
      or note->>'type' is distinct from 'human' or note->>'actorId' is distinct from gate->>'ownerActorId'
      or note->>'stageIndex' is distinct from prev::text or coalesce(note->>'text','') !~ '[^[:space:]]' then
      raise exception '[GATE_LOCKED] 请由责任人处理验证结果';
    end if;
    if stage=prev and not note ? 'returnTo' then return; end if;
    if stage<prev and body->'stages'->stage->>'slot' in ('coder','clarifier') and note->>'returnTo'=stage::text then return; end if;
    select count(*) into targets from public.deliveries where requirement_id=(body->>'requirementId')::bigint;
    if stage<>prev+1 or note ? 'returnTo' or not exists(
      select 1 from jsonb_array_elements(body->'stages') with ordinality s(v,n)
      where n>prev+1 and v->>'slot'='review')
      or gate->>'verification'<>'manual' or not private.collab_report_current(body,report)
      or left(note->>'text',length(prefix))<>prefix
      or not private.collab_evidence_complete(substr(note->>'text',length(prefix)+1),targets) then
      raise exception '[STALE_REPORT] 请核对最新报告并逐仓补充人工核验依据';
    end if;
  elsif old->'stages'->prev->>'slot'='tester' and (stage>prev or body->>'status'='completed')
    and exists(select 1 from jsonb_array_elements(old->'messages') m where m->>'type'='failed' and m->>'docId'=report->>'id')
    and not exists(select 1 from jsonb_array_elements(body->'messages') with ordinality m(v,n)
      where n>jsonb_array_length(old->'messages') and v->>'type'='summary' and v->>'stageIndex'=prev::text
        and v->>'actorId'=old->'stages'->prev->>'actorId' and body#>>'{docs,-1,actorId}'=v->>'actorId'
        and not v ? 'commentIndex' and v->>'docId'<>report->>'id' and v->>'docId'=body#>>'{docs,-1,id}'
        and body#>>'{docs,-1,kind}'='report' and private.collab_report_current(body,body->'docs'->-1)) then
    raise exception '[STALE_REPORT] 请重新运行验证并发布新报告';
  end if;
end$$;
revoke all on function private.collab_verify_decision(jsonb,jsonb,jsonb) from public,anon,authenticated;

create function private.collab_check_basis(old jsonb, body jsonb)
returns void language plpgsql set search_path=pg_catalog as $$
declare
  item jsonb; requirement jsonb; report jsonb;
  prev int := (old->>'stageIndex')::int;
  stage int := (body->>'stageIndex')::int;
  reviewer int;
begin
  select v into requirement from jsonb_array_elements(body->'docs') with ordinality d(v,n)
    where v->>'kind'='requirement' order by n desc limit 1;
  select v into report from jsonb_array_elements(old->'docs') with ordinality d(v,n)
    where v->>'kind'='report' order by n desc limit 1;
  select n-1 into reviewer from jsonb_array_elements(body->'stages') with ordinality s(v,n)
    where v->>'slot'='spec_reviewer' order by n limit 1;
  for item in select v from jsonb_array_elements(body->'messages') with ordinality m(v,n)
    where n>coalesce(jsonb_array_length(old->'messages'),0) loop
    if item ? 'reviewedDocId' and (prev is distinct from reviewer or stage<>prev+1
      or item->>'stageIndex' is distinct from prev::text or item->>'reviewedDocId' is distinct from requirement->>'id'
      or not (item->>'type'='summary' or (item->>'type'='human' and body->'override' is distinct from old->'override'))) then
      raise exception '[REDTEAM_LOCKED] 评审记录与当前需求页不一致';
    end if;
    if item ? 'retestBasis' and ((old#>>'{gate,kind}' is distinct from 'acceptance'
      and (old#>>'{gate,verification}' is distinct from 'manual' or private.collab_report_current(body,report)))
      or item->>'type' is distinct from 'human' or item->>'returnTo' is distinct from stage::text
      or body->'stages'->stage->>'slot' is distinct from 'coder'
      or item->>'retestBasis' is distinct from report->>'id' or report is null) then
      raise exception '[STALE_REPORT] 重测依据与验收报告不一致';
    end if;
  end loop;
  if reviewer is not null and stage>reviewer and (requirement->>'version')::int>1
    and (stage>prev or body->>'status'='completed' or body->'docs' is distinct from old->'docs')
    and not exists(select 1 from jsonb_array_elements(body->'messages') m
      where m->>'stageIndex'=reviewer::text and m->>'reviewedDocId'=requirement->>'id') then
    raise exception '[REDTEAM_LOCKED] 需求页已更新，请重新评审';
  end if;
  if body#>'{gate,verification}' is not null and
    (coalesce(body#>>'{gate,verification}','') not in ('failed','manual')
      or body#>>'{gate,kind}' is distinct from 'question' or body->'stages'->stage->>'slot' is distinct from 'tester') then
    raise exception '[INVALID_GATE] 验证门禁无效';
  end if;
  perform private.collab_verify_decision(old,body,report);
end$$;
revoke all on function private.collab_check_basis(jsonb,jsonb) from public,anon,authenticated;
