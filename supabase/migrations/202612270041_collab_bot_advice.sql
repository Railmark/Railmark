alter function private.collab_node_policy(bigint,jsonb,jsonb) rename to collab_node_policy_before_advice;
create function private.collab_node_policy(t bigint, stages jsonb, node jsonb)
returns void language plpgsql set search_path=pg_catalog as $$
declare targets jsonb := node#>'{nodePolicy,consultTargets}';
begin
  if targets is not null and (jsonb_typeof(targets)<>'array' or jsonb_array_length(targets)>32
    or (select count(distinct x) from jsonb_array_elements(targets) x)<>jsonb_array_length(targets)
    or exists(select 1 from jsonb_array_elements(targets) x where jsonb_typeof(x)<>'string' or not exists(
      select 1 from jsonb_array_elements(stages) s where s->'id'=x and s->'actorId'<>node->'actorId'))) then
    raise exception '[INVALID_SESSION] 咨询对象配置无效';
  end if;
  perform private.collab_node_policy_before_advice(t,stages,node#-'{nodePolicy,consultTargets}');
end$$;
revoke all on function private.collab_node_policy(bigint,jsonb,jsonb) from public,anon,authenticated;

create function private.collab_advice(t bigint, actor bigint, old jsonb, body jsonb, leased boolean)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  pos int := (old->>'stageIndex')::int;
  stage jsonb := old->'stages'->pos;
  note jsonb := body#>'{messages,-1}';
  advice jsonb := note->'advice';
  prior jsonb;
  target jsonb;
  target_index int;
  person public.team_actors;
  expected jsonb;
begin
  select v into prior from jsonb_array_elements(old->'messages') v
    where v->'id'=old#>'{gate,id}' and v#>>'{advice,kind}'='ask';
  if advice is null and prior is null then return; end if;
  if not leased or not old ? 'workflowSnapshot' or stage ? 'wave' or stage->>'slot' in ('coder','tester') or old->>'status'='completed'
    or note - array['id','type','actorId','stageIndex','text','createdAt','advice','unverifiedItems'] <> '{}'
    or jsonb_typeof(note->'id') is distinct from 'string' or btrim(note->>'id')=''
    or jsonb_typeof(note->'text') is distinct from 'string' or btrim(note->>'text')=''
    or jsonb_typeof(note->'createdAt') is distinct from 'string' or length(note->>'text')>8000
    or old->'messages'||note is distinct from body->'messages'
    or exists(select 1 from jsonb_array_elements(old->'messages') v where v->'id'=note->'id')
    or (body-array['messages','status','gate','revision','updatedAt']) is distinct from
       (old-array['messages','status','gate','revision','updatedAt']) then
    raise exception '[INVALID_ADVICE] 主动咨询请求无效';
  end if;
  select v,n-1 into target,target_index from jsonb_array_elements(old->'stages') with ordinality s(v,n)
    where v->'id'=coalesce(prior#>'{advice,targetId}',advice->'targetId');
  select * into person from team_actors where team_id=t and id=(target->>'actorId')::bigint and enabled;
  if person.id is null or stage->'actorId'=target->'actorId' or
    not coalesce(stage#>'{nodePolicy,consultTargets}' @> jsonb_build_array(target->'id'),false)
    or (person.kind='human' and not exists(select 1 from team_members where team_id=t and user_id=person.user_id))
    or not exists(select 1 from team_actors where team_id=t and enabled and kind='bot' and id::text=stage->>'actorId') then
    raise exception '[INVALID_ADVICE] 咨询对象已变更，请重新选择';
  end if;
  if prior is null then
    expected := jsonb_build_object('id',note->'id','reason',note->'text','kind','question',
      'ownerActorId',case when person.kind='human' then person.id else coalesce(
        (select product_actor_id from requirements where team_id=t and id=(old->>'requirementId')::bigint),
        (old->>'creatorActorId')::bigint,actor) end);
    if old ? 'gate' or old->>'status'<>'running' or advice->>'kind' is distinct from 'ask'
      or advice - array['kind','targetId']<>'{}' or note ? 'unverifiedItems' or length(note->>'text')>2000
      or note->>'type'<>'question' or note->'actorId' is distinct from stage->'actorId'
      or note->'stageIndex' is distinct from old->'stageIndex' or body->>'status'<>'blocked'
      or body->'gate' is distinct from expected or exists(select 1 from jsonb_array_elements(old->'messages') m
        where m->'stageIndex'=old->'stageIndex' and m#>>'{advice,kind}'='ask') then
      raise exception '[INVALID_ADVICE] 主动咨询请求无效';
    end if;
  elsif body ? 'gate' or body->>'status'<>'running'
      or advice is distinct from jsonb_build_object('kind','reply','requestId',prior->'id')
      or note->'actorId' is distinct from target->'actorId' or note->'stageIndex' is distinct from to_jsonb(target_index)
      or (person.kind='human' and (actor<>person.id or note->>'type'<>'human' or note ? 'unverifiedItems'))
      or (person.kind='bot' and (note->>'type'<>'summary' or note->'unverifiedItems' is distinct from '[]')) then
    raise exception '[INVALID_ADVICE] 请由指定成员回复咨询';
  end if;
end$$;
revoke all on function private.collab_advice(bigint,bigint,jsonb,jsonb,boolean) from public,anon,authenticated;

-- Advice is a separate transcript stream. The ordinary ledger must never use
-- a consultant's answer as a node summary, approval or delivery evidence.
create function private.collab_without_advice(snapshot jsonb)
returns jsonb language sql stable set search_path=pg_catalog as $$
  select jsonb_set(snapshot,'{messages}',coalesce(jsonb_agg(v order by n),'[]'))
    from jsonb_array_elements(snapshot->'messages') with ordinality m(v,n) where not v ? 'advice'
$$;
revoke all on function private.collab_without_advice(jsonb) from public,anon,authenticated;
alter function private.collab_guard(bigint,bigint,jsonb,jsonb,boolean) rename to collab_guard_before_advice;
create function private.collab_guard(t bigint, actor bigint, old jsonb, body jsonb, leased boolean)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  special boolean := body#>'{messages,-1}' ? 'advice' and jsonb_array_length(body->'messages')>coalesce(jsonb_array_length(old->'messages'),0);
begin
  if jsonb_path_exists(body,'$.messages[*].advice') or coalesce(jsonb_path_exists(old,'$.messages[*].advice'),false) then
    if old is null or octet_length(body::text)>4194304 or exists(
      select 1 from jsonb_array_elements(old->'messages') with ordinality m(v,n)
      where v is distinct from body->'messages'->(n::int-1))
      or exists(select 1 from jsonb_array_elements(body->'messages') with ordinality m(v,n)
        where n>jsonb_array_length(old->'messages') and v ? 'advice' and n<>jsonb_array_length(body->'messages')) then
      raise exception '[HISTORY_CHANGED] 协作历史不可覆盖';
    end if;
    perform private.workflow_scan_safe(body);
    if special or exists(select 1 from jsonb_array_elements(old->'messages') m
      where m->'id'=old#>'{gate,id}' and m#>>'{advice,kind}'='ask') then
      perform private.collab_advice(t,actor,old,body,leased);
    end if;
    old := private.collab_without_advice(old);
    body := case when special then old || jsonb_build_object('revision',body->'revision','updatedAt',body->'updatedAt')
      else private.collab_without_advice(body) end;
  end if;
  perform private.collab_guard_before_advice(t,actor,old,body,leased);
end$$;
revoke all on function private.collab_guard(bigint,bigint,jsonb,jsonb,boolean) from public,anon,authenticated;
