-- A flow without a requirement document binds the original acceptance text
-- at the human confirmation gate. Only its digest is persisted.
create function private.collab_frozen_changed(body jsonb)
returns boolean language sql stable set search_path=pg_catalog,public as $$
  select exists(select 1 from (select m->>'sourceAcceptanceHash' as digest
    from jsonb_array_elements(body->'messages') with ordinality a(m,n)
    where m ? 'sourceAcceptanceHash' order by n desc limit 1) previous
    join public.requirements r on r.id=(body->>'requirementId')::bigint
    where previous.digest is distinct from encode(sha256(convert_to(r.acceptance,'UTF8')),'hex'))
$$;
revoke all on function private.collab_frozen_changed(jsonb) from public,anon,authenticated;

create function private.collab_reconfirm(old jsonb, body jsonb)
returns boolean language sql stable set search_path=pg_catalog,public as $$
  select coalesce(old ? 'workflowSnapshot' and not body ? 'gate' and body->>'status'='running'
    and body->'stages'->((body->>'stageIndex')::int)->>'slot'='freeze'
    and body#>>'{messages,-1,returnTo}'=body->>'stageIndex'
    and body#>>'{messages,-1,text}' like '原验收标准已变化，请重新确认需求。%'
    and jsonb_array_length(body->'messages')=jsonb_array_length(old->'messages')+1
    and body->'docs'=old->'docs' and private.collab_frozen_changed(old),false)
$$;
revoke all on function private.collab_reconfirm(jsonb,jsonb) from public,anon,authenticated;

create or replace function private.collab_transition(t bigint, actor bigint, old jsonb, body jsonb, leased boolean)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  pos int := (old->>'stageIndex')::int; dest int := (body->>'stageIndex')::int;
  node jsonb := old->'stages'->pos; gate jsonb := old->'gate'; next_gate jsonb := body->'gate';
  last jsonb := body->'messages'->-1; prior jsonb := body->'messages'->-2;
  count_new int := jsonb_array_length(body->'messages')-jsonb_array_length(old->'messages');
  product bigint; human boolean; evidence jsonb;
begin
  select product_actor_id into product from public.requirements where team_id=t and id=(body->>'requirementId')::bigint;
  select kind='human' into human from team_actors where team_id=t and id=(node->>'actorId')::bigint and enabled;
  if old->>'status'='completed' and (body->>'status'<>'completed' or pos<>dest or body->'messages'<>old->'messages'
    or body->'docs'<>old->'docs') then raise exception '[INVALID_SESSION] 已完成协作仅可查看'; end if;
  if next_gate is distinct from gate and next_gate is not null then
    if not leased or count_new<1 or last->>'type' is distinct from 'question' or last->'id' is distinct from next_gate->'id'
      or last->>'stageIndex' is distinct from pos::text or dest<>pos or last->'text' is distinct from next_gate->'reason'
      or not exists(select 1 from team_actors a join team_members m using(team_id,user_id)
        where a.team_id=t and a.enabled and a.kind='human' and a.id::text=next_gate->>'ownerActorId') then
      raise exception '[INVALID_GATE] 决策门禁与节点不一致';
    end if;
    if gate is null then
      if last->'actorId' is distinct from node->'actorId' or (human and
        (next_gate->'ownerActorId' is distinct from node->'actorId'
          or next_gate->>'kind' is distinct from case when node->>'slot'='review' then 'acceptance' else 'question' end))
        or (not human and not next_gate ?| array['approval','verification'] and
          next_gate->>'ownerActorId' is distinct from coalesce(product,(old->>'creatorActorId')::bigint,actor)::text)
        or (next_gate->>'kind'='redteam' and node->>'slot'<>'spec_reviewer')
        or (next_gate->>'kind'='acceptance' and node->>'slot'<>'review') then
        raise exception '[INVALID_GATE] 不可指定其他节点责任人';
      end if;
    elsif not (next_gate ? 'approval' or (count_new=2 and prior ? 'transferTo')) then
      raise exception '[INVALID_TRANSFER] 请使用明确的转交记录';
    end if;
  end if;
  if gate is not null and next_gate is null and not (leased and count_new>0 and last->>'type'='human'
      and last->>'actorId'=actor::text and last->>'stageIndex'=pos::text and btrim(last->>'text')<>'') then
    raise exception '[GATE_LOCKED] 请保留明确的确认或退回记录';
  end if;
  if gate is distinct from next_gate and exists(select 1 from jsonb_array_elements(old->'messages') m
    where m->'id'=gate->'id' and m ? 'questions') and not last ? 'answers'
    and body->'override' is not distinct from old->'override'
    and not (last ? 'returnTo' and last->>'text' like '原验收标准已变化，%') then
    raise exception '[INVALID_ANSWERS] 请先完成当前题单';
  end if;
  if (dest>pos or (body->>'status'='completed' and old->>'status'<>'completed')) and private.collab_frozen_changed(old) then
    raise exception '[STALE_REPORT] 验收依据已变化，请重新确认需求';
  end if;
  if dest<pos then
    if not leased or count_new<1 or last->>'type' is distinct from 'human' or last->>'stageIndex' is distinct from pos::text
      or last->>'returnTo' is distinct from dest::text or body ? 'gate' or body->>'status'<>'running'
      or (node->'rejectTo' is distinct from body->'stages'->dest->'id'
        and not private.collab_revisiting(old,body,actor)
        and not private.collab_reconfirm(old,body)
        and not (body->'stages'->dest->>'slot'='clarifier' and last->>'text' like '原验收标准已变化，%'
          and exists(select 1 from public.requirements r, jsonb_array_elements(old->'docs') d
            where r.team_id=t and r.id=(body->>'requirementId')::bigint and d->>'kind'='requirement'
              and d->>'sourceAcceptanceHash'<>encode(sha256(convert_to(r.acceptance,'UTF8')),'hex')))
        and not (body->'stages'->dest->>'slot'='spec_reviewer' and last->>'text'='需求页已更新，请重新评审并确认新版需求。'
          and exists(select 1 from jsonb_array_elements(old->'docs') d where d->>'kind'='requirement' and (d->>'version')::int>1))) then
      raise exception '[INVALID_SESSION] 退回目标与编排配置不一致';
    end if;
  end if;
  if not coalesce(gate ? 'approval',false) and (dest>pos or (body->>'status'='completed' and old->>'status'<>'completed')
    or (next_gate ? 'approval' and next_gate is distinct from gate)) then
    evidence := case when next_gate ? 'approval' then prior else last end;
    if not leased or count_new<1 or evidence->>'stageIndex' is distinct from pos::text
      or coalesce(btrim(evidence->>'text'),'')='' or evidence ?| array['consultationId','commentIndex','returnTo','transferTo','reviewAction']
      or not coalesce(
        (gate is null and not human and evidence->>'type'='summary' and evidence->'actorId'=node->'actorId')
        or (gate is not null and evidence->>'type'='human' and (
          (gate ? 'approval' and evidence->'approvedNodeId'=node->'id')
          or (gate ? 'contract' and evidence->'contractApproval'=gate->'contract')
          or (gate ? 'verification' and not next_gate ? 'approval')
          or (gate->>'kind'='redteam' and body->'override' is distinct from old->'override')
          or (human and gate->'ownerActorId'=node->'actorId' and not gate ?| array['approval','contract','verification']))),false) then
      raise exception '[INVALID_SESSION] 缺少节点执行或确认记录';
    end if;
  end if;
end$$;
revoke all on function private.collab_transition(bigint,bigint,jsonb,jsonb,boolean) from public,anon,authenticated;
create or replace function private.collab_verify_decision(old jsonb, body jsonb, report jsonb)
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
    if body->'gate'=gate or private.collab_reconfirm(old,body) or private.collab_revisiting(old,body,(gate->>'ownerActorId')::bigint) then return; end if;
    if body ? 'gate' or body->>'status' is distinct from 'running' or body->'docs' is distinct from old->'docs'
      or jsonb_array_length(body->'messages') <> jsonb_array_length(old->'messages')+1
      or note->>'type' is distinct from 'human' or note->>'actorId' is distinct from gate->>'ownerActorId'
      or note->>'stageIndex' is distinct from prev::text or coalesce(note->>'text','') !~ '[^[:space:]]' then
      raise exception '[GATE_LOCKED] 请由责任人处理验证结果';
    end if;
    if stage=prev and not note ? 'returnTo' then return; end if;
    if stage<prev and (body->'stages'->stage->>'slot' in ('coder','clarifier') or
      (body ? 'workflowSnapshot' and body->'stages'->prev->'rejectTo'=body->'stages'->stage->'id')) and note->>'returnTo'=stage::text then return; end if;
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

create or replace function private.collab_report_current(body jsonb, report jsonb)
returns boolean language sql stable set search_path=pg_catalog as $$
  select not private.collab_frozen_changed(body) and report is not null and coalesce(report->>'retestRequired','false')='false'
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
