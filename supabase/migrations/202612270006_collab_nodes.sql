create function private.collab_node_policy(t bigint, stages jsonb, node jsonb)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare policy jsonb := node->'nodePolicy';
begin
  if jsonb_typeof(policy) is distinct from 'object'
    or policy - array['questions','review','outputName','requirements'] <> '{}'
    or jsonb_typeof(policy->'questions') is distinct from 'boolean'
    or jsonb_typeof(policy->'review') is distinct from 'boolean'
    or jsonb_typeof(policy->'outputName') is distinct from 'string'
    or length(policy->>'outputName')>80 or policy->>'outputName' ~ E'[\\r\\n]'
    or jsonb_typeof(policy->'requirements') is distinct from 'string' or length(policy->>'requirements')>2000
    or not exists(select 1 from team_actors where team_id=t and id::text=node->>'actorId' and enabled and kind='bot')
    or (node->>'slot'='spec_reviewer' and policy->'review'<>'true')
    or (policy->'review'='true' and node->>'slot'<>'spec_reviewer' and (
      jsonb_array_length(node->'inputs')=0 or exists(select 1 from jsonb_array_elements(stages) s
        where node->'inputs' @> jsonb_build_array(s->'id') and (s->'actorId'=node->'actorId'
          or exists(select 1 from jsonb_each(s->'targetActors') e where e.value=node->'actorId'))))) then
    raise exception '[INVALID_SESSION] 节点配置或独立评审成员无效';
  end if;
end$$;
revoke all on function private.collab_node_policy(bigint,jsonb,jsonb) from public,anon,authenticated;

-- Resolve the current producer after a return, including returns to its dependencies.
create function private.collab_input_message(snapshot jsonb, origin text)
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
      and not exists(select 1 from transcript later join ancestors a on a.pos::text=later.v->>'returnTo' where later.n>m.n)
    order by (m.v->>'type'='summary') desc,m.n desc limit 1
  )
  select v from current_input i where not node ? 'approverId' or exists(
    select 1 from transcript a where a.n>i.n and a.v->'approvedNodeId'=node->'id' and a.v->'actorId'=node->'approverId')
$$;
revoke all on function private.collab_input_message(jsonb,text) from public,anon,authenticated;

create function private.collab_review_action(actor bigint, old jsonb, body jsonb, item jsonb)
returns void language plpgsql set search_path=pg_catalog as $$
declare
  change jsonb := item->'reviewAction'; origin jsonb; previous text;
begin
  select m into origin from jsonb_array_elements(old->'messages') m, jsonb_array_elements(m#>'{nodeOutput,findings}') f
    where f->'id'=change->'id';
  select v#>>'{reviewAction,action}' into previous from jsonb_array_elements(old->'messages') with ordinality m(v,n)
    where v#>'{reviewAction,id}'=change->'id' order by n desc limit 1;
  if origin is null or item->'stageIndex' is distinct from origin->'stageIndex'
    or not coalesce(to_jsonb(actor)=old->'creatorActorId' or
      to_jsonb(actor)=old->'stages'->((origin->>'stageIndex')::int)->'approverId',false) then
    raise exception '[REVIEW_DENIED] 仅发起人或指定审批人可处理评审意见' using errcode='42501';
  end if;
  if old->>'status'='completed' or item->>'type'<>'human'
    or item - array['id','type','actorId','stageIndex','text','createdAt','reviewAction'] <> '{}'
    or jsonb_typeof(change)<>'object' or change - array['id','action','evidence'] <> '{}'
    or coalesce(change->>'action','') not in ('close','withdraw','reopen')
    or (change->>'action'='reopen')<>(coalesce(previous,'reopen')<>'reopen')
    or change->'evidence' is distinct from item->'text' or item->>'text' !~ '[^[:space:]]' or length(item->>'text')>2000
    or body->'messages' is distinct from (old->'messages'||item)
    or (body - array['revision','updatedAt','messages']) is distinct from (old - array['revision','updatedAt','messages']) then
    raise exception '[INVALID_REVIEW] 评审状态或处理依据无效';
  end if;
end$$;
revoke all on function private.collab_review_action(bigint,jsonb,jsonb,jsonb) from public,anon,authenticated;

create function private.collab_node_message(t bigint, actor bigint, old jsonb, body jsonb, leased boolean, item jsonb)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  node jsonb := body->'stages'->((item->>'stageIndex')::int); policy jsonb := node->'nodePolicy';
  result jsonb := item->'nodeOutput'; input jsonb; expected jsonb := '[]'; source_id text; row jsonb; field text;
begin
  if item ? 'reviewAction' then
    perform private.collab_review_action(actor,old,body,item);
    return;
  end if;
  if item->>'type'<>'summary' or item ?| array['consultationId','commentIndex'] or policy is null then
    if item ? 'nodeOutput' then raise exception '[INVALID_OUTPUT] 仅正式节点可发布产物'; end if;
    return;
  end if;
  if not leased or item->'stageIndex' is distinct from old->'stageIndex' or old ? 'gate'
    or not exists(select 1 from team_actors a where a.team_id=t and a.enabled and a.kind='bot' and a.id::text=item->>'actorId')
    or jsonb_typeof(result) is distinct from 'object' or result - array['name','body','inputs','findings','decisions'] <> '{}'
    or jsonb_typeof(result->'name') is distinct from 'string'
    or result->>'name' is distinct from coalesce(nullif(policy->>'outputName',''),node->>'title')
    or jsonb_typeof(result->'body') is distinct from 'string' or result->>'body' !~ '[^[:space:]]'
    or length(result->>'body')>12000 or jsonb_typeof(result->'inputs') is distinct from 'array'
    or jsonb_typeof(result->'findings') is distinct from 'array' or jsonb_array_length(result->'findings')>50
    or jsonb_typeof(result->'decisions') is distinct from 'array' or jsonb_array_length(result->'decisions')>100
    or (policy->'review'='false' and result->'findings'<>'[]')
    or (node->>'slot'='spec_reviewer' and result->'findings'<>'[]' and
      (item ? 'reviewedDocId' or body#>>'{gate,kind}' is distinct from 'redteam')) then
    raise exception '[INVALID_OUTPUT] 节点产物与编排配置不一致';
  end if;
  for source_id in select jsonb_array_elements_text(node->'inputs') loop
    input := private.collab_input_message(old,source_id);
    if input is null then raise exception '[INVALID_OUTPUT] 缺少上游产物或审批记录'; end if;
    expected := expected||jsonb_build_array(input->'id');
  end loop;
  if expected<>result->'inputs' then raise exception '[INVALID_OUTPUT] 上游产物引用已变化'; end if;
  for row in select value from jsonb_array_elements(result->'findings') loop
    if jsonb_typeof(row)<>'object' or row - array['id','inputId','quote','text'] <> '{}'
      or not expected @> jsonb_build_array(row->'inputId') or
      (select count(*) from jsonb_array_elements(body->'messages') m, jsonb_array_elements(m#>'{nodeOutput,findings}') f
       where f->'id'=row->'id')<>1 then raise exception '[INVALID_OUTPUT] 评审意见编号或来源无效'; end if;
    foreach field in array array['id','inputId','quote','text'] loop
      if jsonb_typeof(row->field) is distinct from 'string' or row->>field !~ '[^[:space:]]' or length(row->>field)>1200
        then raise exception '[INVALID_OUTPUT] 评审意见缺少引用或依据'; end if;
    end loop;
    select m into input from jsonb_array_elements(old->'messages') m where m->'id'=row->'inputId';
    if position(row->>'quote' in input->>'text')=0 and position(row->>'quote' in coalesce(input#>>'{nodeOutput,body}',''))=0
      and not exists(select 1 from jsonb_array_elements(old->'docs') d
        where d->'id'=input->'docId' and position(row->>'quote' in d->>'markdown')>0) then
      raise exception '[INVALID_OUTPUT] 评审意见必须引用上游原文';
    end if;
  end loop;
  for row in select value from jsonb_array_elements(result->'decisions') loop
    if jsonb_typeof(row)<>'object' or row - array['cardId','questionId','clause'] <> '{}'
      or jsonb_typeof(row->'clause') is distinct from 'string' or row->>'clause' !~ '[^[:space:]]'
      or length(row->>'clause')>1200 or position(row->>'clause' in result->>'body')=0
      or not exists(select 1 from jsonb_array_elements(old->'messages') m,jsonb_array_elements(m->'answers') a
        where m->'stageIndex'=item->'stageIndex' and m->'answerTo'=row->'cardId' and a->'id'=row->'questionId')
      or (select count(*) from jsonb_array_elements(result->'decisions') d
        where d->'cardId'=row->'cardId' and d->'questionId'=row->'questionId')<>1 then
      raise exception '[INVALID_OUTPUT] 答复条款缺少有效题单或正文依据';
    end if;
  end loop;
end$$;
revoke all on function private.collab_node_message(bigint,bigint,jsonb,jsonb,boolean,jsonb) from public,anon,authenticated;
