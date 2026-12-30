-- Logical declarations only. Neither device bindings nor grants belong in the team ledger.
create function private.valid_capability_scope(items jsonb, is_node boolean)
returns boolean language plpgsql immutable set search_path=pg_catalog as $$
declare
  item jsonb;
  pair text;
  allowed text[] := case when is_node then array['target','capability','required'] else array['target','capability'] end;
  seen jsonb := '[]';
begin
  if jsonb_typeof(items) is distinct from 'array' then return false; end if;
  if jsonb_array_length(items)>32 or (is_node and jsonb_array_length(items)=0) then return false; end if;
  for item in select value from jsonb_array_elements(items) loop
    if jsonb_typeof(item)<>'object' then return false; end if;
    if item - allowed <> '{}' or jsonb_typeof(item->'target') is distinct from 'string'
      or (item->>'target') collate "C" !~ '^[a-z][a-z0-9-]{0,63}$'
      or jsonb_typeof(item->'capability') is distinct from 'string'
      or item->>'capability' not in ('web.read','web.interact','db.read','desktop.observe','desktop.interact')
      or (is_node and jsonb_typeof(item->'required') is distinct from 'boolean')
      or seen @> jsonb_build_array(item-'required') then return false; end if;
    seen := seen || jsonb_build_array(item-'required');
    pair := case item->>'capability' when 'web.interact' then 'web.read' when 'desktop.interact' then 'desktop.observe' end;
    if pair is not null and not exists(
      select from jsonb_array_elements(items) x
      where x->>'target'=item->>'target' and x->>'capability'=pair
        and (not is_node or item->'required'='false' or x->'required'='true')
    ) then return false; end if;
  end loop;
  return true;
end$$;
revoke all on function private.valid_capability_scope(jsonb,boolean) from public,anon,authenticated;

create function private.guard_bot_capability_scope() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if new.bot_config ? 'capabilities' then
    if new.kind<>'bot' or not private.valid_capability_scope(new.bot_config->'capabilities',false) then
      raise exception '[INVALID_CAPABILITIES] Bot 能力声明无效';
    end if;
  elsif tg_op='UPDATE' and old.bot_config ? 'capabilities' and old.bot_config->'capabilities'<>'[]' then
    raise exception '[CAPABILITIES_REQUIRED] 请使用新版客户端确认 Bot 能力配置';
  end if;
  return new;
end$$;
revoke all on function private.guard_bot_capability_scope() from public,anon,authenticated;
create trigger guard_bot_capability_scope before insert or update of bot_config,kind on public.team_actors
  for each row execute function private.guard_bot_capability_scope();

alter function private.collab_node_policy(bigint,jsonb,jsonb) rename to collab_node_policy_before_capabilities;
create function private.collab_node_policy(t bigint, stages jsonb, node jsonb)
returns void language plpgsql set search_path=pg_catalog as $$
declare
  policy jsonb := node->'nodePolicy';
  scope jsonb := policy->'capabilities';
  ceiling jsonb;
begin
  if policy ?| array['capabilities','capabilityActorId'] then
    if not private.valid_capability_scope(scope,true)
      or jsonb_typeof(policy->'capabilityActorId') is distinct from 'number'
      or policy->'capabilityActorId' is distinct from node->'actorId' then
      raise exception '[INVALID_CAPABILITIES] 能力范围或执行人无效';
    end if;
    select a.bot_config->'capabilities' into ceiling from public.team_actors a
    where a.team_id=t and a.id::text=node->>'actorId' and a.enabled and a.kind='bot';
    if not private.valid_capability_scope(ceiling,false)
      or exists(select from jsonb_array_elements(scope) x where not ceiling @> jsonb_build_array(x-'required')) then
      raise exception '[INVALID_CAPABILITIES] 节点能力超出 Bot 范围';
    end if;
  end if;
  perform private.collab_node_policy_before_capabilities(t,stages,
    (node#-'{nodePolicy,capabilities}')#-'{nodePolicy,capabilityActorId}');
end$$;
revoke all on function private.collab_node_policy(bigint,jsonb,jsonb) from public,anon,authenticated;
