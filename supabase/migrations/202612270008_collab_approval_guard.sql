-- Delivery receipts require a Bot summary. Ordinary human confirmations can
-- supply inputs to other nodes through the existing approval gate.
create function private.collab_approval_guard()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
declare
  body jsonb := new.snapshot;
  previous jsonb;
begin
  if not body ? 'workflowSnapshot' then return new; end if;
  if tg_op='INSERT' then
    if exists(select 1 from jsonb_array_elements(body->'stages') s where s->>'slot'='coder')
      and exists(select 1 from jsonb_array_elements(body->'stages') with ordinality s(node,n)
        join team_actors a on a.team_id=new.team_id and a.id::text=node->>'actorId' and a.kind='human'
        where node ? 'approverId' and n < (select min(pos) from jsonb_array_elements(body->'stages')
          with ordinality t(step,pos) where step->>'slot'='tester')) then
      raise exception '[INVALID_APPROVAL] 交付流程中，测试前需独立审批的节点请指定 Bot 执行。';
    end if;
    return new;
  end if;

  previous := old.snapshot;
  if previous->'docs'=body->'docs' and not exists(
    select 1 from jsonb_array_elements(body->'messages') with ordinality m(item,n)
      where n>jsonb_array_length(previous->'messages') and item ? 'commentIndex'
  ) then return new; end if;
  -- Resolve the approved producer against the previous snapshot. A correction
  -- can use a different editor, and the original document can have revisions.
  if exists(
    select 1 from jsonb_array_elements(previous->'stages') stage
    join lateral (select private.collab_input_message(previous,stage->>'id') as source) producer on true
    join jsonb_array_elements(previous->'docs') doc on doc->'id'=source->'docId'
    where stage ? 'approverId'
      and not exists(select 1 from jsonb_array_elements(previous->'docs') later
        join jsonb_array_elements(previous->'messages') m on m->'docId'=later->'id'
        where later->'kind'=doc->'kind' and (later->>'version')::int>(doc->>'version')::int
          and m->>'type'='summary' and not m ?| array['commentIndex','consultationId'])
      and (
      exists(select 1 from jsonb_array_elements(body->'messages') with ordinality m(item,n)
        join jsonb_array_elements(previous->'docs') prior on prior->'id'=body->'comments'->((item->>'commentIndex')::int)->'docId'
        where n>jsonb_array_length(previous->'messages') and item ? 'commentIndex'
          and prior->'kind'=doc->'kind' and (prior->>'version')::int >= (doc->>'version')::int)
      or exists(select 1 from jsonb_array_elements(body->'docs') with ordinality d(revision,n)
        where n>jsonb_array_length(previous->'docs') and revision->'kind'=doc->'kind'
          and not exists(select 1 from jsonb_array_elements(body->'messages') with ordinality m(item,pos)
            where pos>jsonb_array_length(previous->'messages') and item->'docId'=revision->'id'
              and item->'stageIndex'=previous->'stageIndex' and item->>'type'='summary'
              and not item ?| array['commentIndex','consultationId'])))
  ) then
    raise exception '[INVALID_APPROVAL] 文档已通过审批，请先按流程退回原节点再修订。';
  end if;
  return new;
end$$;
revoke all on function private.collab_approval_guard() from public,anon,authenticated;
create trigger collab_approval_guard before insert or update of snapshot on public.collab_sessions
  for each row execute function private.collab_approval_guard();
