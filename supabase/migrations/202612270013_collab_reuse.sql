-- Resolve the current producer after a return, including returns to its dependencies.
create or replace function private.collab_input_message(snapshot jsonb, origin text)
returns jsonb language sql stable set search_path=pg_catalog as $$
  with recursive nodes as (
    select n-1 as pos, v as node from jsonb_array_elements(snapshot->'stages') with ordinality s(v,n)
  ), ancestors as (
    select * from nodes where node->>'id'=origin
    union select a.* from nodes a join ancestors b on b.node->'inputs' @> jsonb_build_array(a.node->'id')
  ), transcript as (
    select n,v from jsonb_array_elements(snapshot->'messages') with ordinality m(v,n)
  ), current_input as (
    select m.n,m.v,s.node from transcript m join nodes s on s.pos::text=m.v->>'stageIndex'
    where s.node->>'id'=origin and m.v->'actorId'=s.node->'actorId'
      and m.v->>'type' in ('summary','human')
      and not m.v ?| array['consultationId','commentIndex','reviewAction','returnTo','transferTo']
      and not exists(select 1 from transcript later join ancestors a on a.pos::text=later.v->>'returnTo'
      or (later.v ? 'returnTo' and a.pos::text=later.v->>'stageIndex')
      or ((later.v->>'returnTo')::int<=s.pos and snapshot->'stages'->((later.v->>'returnTo')::int)->>'slot' in ('freeze','clarifier'))
      where later.n>m.n)
    order by (m.v->>'type'='summary') desc,m.n desc limit 1
  )
  select v from current_input i where not node ? 'approverId' or exists(
    select 1 from transcript a where a.n>i.n and a.v->'approvedNodeId'=node->'id' and a.v->'actorId'=node->'approverId')
$$;
revoke all on function private.collab_input_message(jsonb,text) from public,anon,authenticated;

-- A return may revisit an independent branch. Only move one position using
-- previously committed evidence. The ordinary guard still checks the lease,
-- immutable history, workflow snapshot, and the mandatory final report.
create function private.collab_reuse(t bigint, old jsonb, body jsonb, leased boolean)
returns boolean language plpgsql stable set search_path=pg_catalog,public as $$
declare
  pos int := (old->>'stageIndex')::int; node jsonb := old->'stages'->pos;
  source jsonb; decision jsonb; history jsonb; actor_kind text;
  expected jsonb := '[]'; input jsonb; source_id text;
begin
  if not leased or not old ? 'workflowSnapshot' or private.collab_frozen_changed(old) or old ? 'gate' or body ? 'gate'
    or old->>'status'<>'running' or node->>'slot' not in ('custom','sre','sql_review')
    or (old - array['stageIndex','status','updatedAt','revision']) is distinct from
       (body - array['stageIndex','status','updatedAt','revision'])
    or not ((body->>'stageIndex')::int=pos+1 and body->>'status'='running' or
      pos=jsonb_array_length(old->'stages')-1 and body->>'stageIndex'=pos::text and body->>'status'='completed') then
    return false;
  end if;
  if not exists(select 1 from jsonb_array_elements(old->'messages') m
      where (m->>'returnTo')::int<pos and (m->>'stageIndex')::int>pos) then return false; end if;
  select kind into actor_kind from team_actors where team_id=t and enabled and id::text=node->>'actorId';
  if actor_kind is null then return false; end if;
  source := private.collab_input_message(old,node->>'id');
  if source is null or source ? 'docId' or btrim(source->>'text')='' or
    (source ? 'inputRevision' and source->>'inputRevision' is distinct from
      (select revision::text from public.requirements where team_id=t and id=(old->>'requirementId')::bigint)) then
    return false;
  end if;
  select jsonb_agg(m order by n) into history from jsonb_array_elements(old->'messages') with ordinality a(m,n)
    where m->>'stageIndex'=pos::text and not m ?| array['consultationId','commentIndex','reviewAction'];
  if node ? 'approverId' then
    decision := history->-1;
    if history->-3 is distinct from source or history->-2->>'type' is distinct from 'question'
      or decision->>'type' is distinct from 'human' or decision->'approvedNodeId' is distinct from node->'id'
      or decision->'actorId' is distinct from node->'approverId'
      or not exists(select 1 from team_actors where team_id=t and enabled and kind='human' and id::text=node->>'approverId')
      then return false; end if;
  elsif history->-1 is distinct from source then return false;
  end if;
  for source_id in select jsonb_array_elements_text(node->'inputs') loop
    input := private.collab_input_message(old,source_id);
    if input is null or not exists(select 1 from jsonb_array_elements(old->'messages') with ordinality m(v,n)
      where v->'id'=input->'id' and n<(select pos from jsonb_array_elements(old->'messages') with ordinality o(item,pos)
        where item->'id'=source->'id')) then return false; end if;
    expected := expected||jsonb_build_array(input->'id');
  end loop;
  if actor_kind='human' then
    return source->>'type'='human' and history->(case when node ? 'approverId' then -4 else -2 end)->>'type'='question';
  end if;
  if source->>'type'<>'summary' or (node ? 'nodePolicy' and not source ? 'nodeOutput') then return false; end if;
  return not source ? 'nodeOutput' or source#>'{nodeOutput,inputs}'=expected;
end$$;
revoke all on function private.collab_reuse(bigint,jsonb,jsonb,boolean) from public,anon,authenticated;

create or replace function private.collab_decision(t bigint, actor bigint, old jsonb, body jsonb, leased boolean)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  gate jsonb := old->'gate'; next_gate jsonb := body->'gate';
  pos int := (old->>'stageIndex')::int; node jsonb := old->'stages'->pos;
  dest int := (body->>'stageIndex')::int;
  count_new int := jsonb_array_length(body->'messages')-jsonb_array_length(old->'messages');
  last jsonb := body->'messages'->-1; prior jsonb := body->'messages'->-2;
  item jsonb;
begin
  if old is null then return; end if;
  if old ? 'workflowSnapshot' and count_new=0 and private.collab_reuse(t,old,body,leased) then return; end if;
  if old ? 'workflowSnapshot' then perform private.collab_transition(t,actor,old,body,leased); end if;
  for item in select v from jsonb_array_elements(body->'messages') with ordinality m(v,n)
    where n>jsonb_array_length(old->'messages') loop
    if item ? 'transferTo' and (not leased or count_new<>2 or item<>prior or item->>'type'<>'human'
      or item - array['id','type','text','actorId','stageIndex','createdAt','transferTo'] <> '{}'
      or item->>'stageIndex' is distinct from pos::text or dest<>pos
      or gate->>'kind' is distinct from 'question' or gate ?| array['verification','contract','approval']
      or gate->>'ownerActorId' is distinct from actor::text or node->>'slot' in ('freeze','review')
      or exists(select 1 from jsonb_array_elements(old->'messages') m where m->'id'=gate->'id' and m ? 'questions')
      or jsonb_typeof(item->'transferTo') is distinct from 'number' or item->>'transferTo'=actor::text
      or not exists(select 1 from team_actors a join team_members m using(team_id,user_id)
        where a.team_id=t and a.enabled and a.kind='human' and a.id::text=item->>'transferTo'
          and private.collab_mentions(t,item->>'text')=array[a.id] and private.collab_transfer_allowed(t,old,a.id))
      or last->>'type' is distinct from 'question' or last->>'actorId' is distinct from actor::text
      or last->>'stageIndex' is distinct from pos::text or last->'text' is distinct from item->'text'
      or last - array['id','type','text','actorId','stageIndex','createdAt'] <> '{}'
      or next_gate is distinct from jsonb_build_object('id',last->'id','reason',item->'text','kind','question','ownerActorId',item->'transferTo')
      or (body - array['gate','messages','updatedAt','revision']) is distinct from
        (old - array['gate','messages','updatedAt','revision'])) then
      raise exception '[INVALID_TRANSFER] 仅当前责任人可转交普通确认门禁';
    end if;
    if item ? 'approvedNodeId' and (gate is not distinct from next_gate or gate->'approval' is distinct from 'true' or item<>last
      or item->'approvedNodeId' is distinct from node->'id' or item->>'type'<>'human'
      or item - array['id','type','text','actorId','stageIndex','createdAt','approvedNodeId'] <> '{}') then
      raise exception '[INVALID_APPROVAL] 审批记录与当前节点不一致';
    end if;
  end loop;
  if gate is not null and next_gate is not null and gate->'ownerActorId' is distinct from next_gate->'ownerActorId'
    and not (next_gate ? 'approval' or (count_new=2 and prior ? 'transferTo')) then
    raise exception '[INVALID_TRANSFER] 请使用明确的转交记录';
  end if;
  if next_gate ? 'approval' and (not node ? 'approverId' or next_gate->'approval' is distinct from 'true' or next_gate->>'kind'<>'question'
    or next_gate ?| array['contract','verification'] or next_gate->'ownerActorId' is distinct from node->'approverId'
    or dest<>pos or (gate is distinct from next_gate and (not leased or count_new<>2
      or last->>'type' is distinct from 'question' or last->'id' is distinct from next_gate->'id'
      or last->'actorId' is distinct from node->'actorId' or last->>'stageIndex' is distinct from pos::text
      or last->'text' is distinct from next_gate->'reason' or last ? 'questions'
      or prior->>'stageIndex' is distinct from pos::text or prior ?| array['consultationId','commentIndex','returnTo']
      or (prior->>'type' is distinct from 'summary' and (prior->>'type' is distinct from 'human' or gate is null))))) then
    raise exception '[INVALID_APPROVAL] 审批门禁无效';
  end if;
  if gate ? 'approval' and gate is distinct from next_gate and private.collab_reconfirm(old,body) then return; end if;
  if gate ? 'approval' and gate is distinct from next_gate then
    if not leased or next_gate is not null or count_new<>1 or last->>'type' is distinct from 'human'
      or last->>'actorId' is distinct from gate->>'ownerActorId' or last->>'stageIndex' is distinct from pos::text
      or body->'docs' is distinct from old->'docs' or coalesce(btrim(last->>'text'),'')=''
      or not ((last ? 'approvedNodeId' and (dest=pos+1 and body->>'status'='running' or
        dest=pos and pos=jsonb_array_length(body->'stages')-1 and body->>'status'='completed'))
        or (last ? 'returnTo' and dest<pos and body->>'status'='running' and node->'rejectTo'=body->'stages'->dest->'id')) then
      raise exception '[INVALID_APPROVAL] 请由指定审批人确认或退回';
    end if;
  elsif node ? 'approverId' and (dest>pos or (body->>'status'='completed' and old->>'status'<>'completed')) then
    raise exception '[INVALID_APPROVAL] 请先完成节点审批';
  end if;
end$$;
revoke all on function private.collab_decision(bigint,bigint,jsonb,jsonb,boolean) from public,anon,authenticated;
