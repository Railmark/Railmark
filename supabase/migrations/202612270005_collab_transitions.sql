-- Match the composer boundary and longest display name first. Ambiguous names
-- must never select an account by its position in the team roster.
create function private.collab_mentions(t bigint, content text)
returns bigint[] language plpgsql stable set search_path=pg_catalog,public as $$
declare
  part text; target bigint; matches int; ids bigint[] := '{}';
begin
  foreach part in array (string_to_array(content,'@'))[2:] loop
    with candidates as (
      select id, length(display_name) as size from team_actors
      where team_id=t and enabled and starts_with(part,display_name)
        and substr(part,length(display_name)+1,1) !~ '[a-zA-Z0-9_/-]'
    )
    select count(*),min(id) into matches,target from candidates where size=(select max(size) from candidates);
    if matches>1 then raise exception '[INVALID_ACTOR] 存在重名成员'; end if;
    if target is not null and not target=any(ids) then ids := array_append(ids,target); end if;
  end loop;
  return ids;
end$$;
revoke all on function private.collab_mentions(bigint,text) from public,anon,authenticated;

create function private.collab_transition(t bigint, actor bigint, old jsonb, body jsonb, leased boolean)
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
  if dest<pos then
    if not leased or count_new<1 or last->>'type' is distinct from 'human' or last->>'stageIndex' is distinct from pos::text
      or last->>'returnTo' is distinct from dest::text or body ? 'gate' or body->>'status'<>'running'
      or (node->'rejectTo' is distinct from body->'stages'->dest->'id'
        and not private.collab_revisiting(old,body,actor)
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
