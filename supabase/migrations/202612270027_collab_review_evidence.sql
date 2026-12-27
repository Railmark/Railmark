create function private.collab_review_quote(snapshot jsonb, producer jsonb, basis jsonb)
returns boolean language plpgsql stable set search_path=pg_catalog as $$
declare
  source jsonb; doc jsonb;
begin
  source := private.collab_input_message(snapshot,snapshot->'stages'->((producer->>'stageIndex')::int)->>'id');
  if source is null or source->'id' is distinct from basis->'inputId'
    or basis - array['inputId','documentId','quote'] <> '{}'
    or jsonb_typeof(basis->'quote') is distinct from 'string' or basis->>'quote' !~ '[^[:space:]]'
    or length(basis->>'quote')>1200 then return false; end if;
  with recursive versions(id) as (
    select source->'docId' where source ? 'docId'
    union select m->'docId' from jsonb_array_elements(snapshot->'messages') m
      join versions v on snapshot->'comments'->((m->>'commentIndex')::int)->'docId'=v.id
      where m ? 'commentIndex' and m ? 'docId'
  )
  select d into doc from jsonb_array_elements(snapshot->'docs') with ordinality docs(d,n)
    where d->'id' in (select id from versions) order by n desc limit 1;
  return doc->'id' is not distinct from basis->'documentId' and
    (position(basis->>'quote' in source->>'text')>0 or position(basis->>'quote' in coalesce(source#>>'{nodeOutput,body}',''))>0
      or position(basis->>'quote' in coalesce(doc->>'markdown',''))>0);
end$$;
revoke all on function private.collab_review_quote(jsonb,jsonb,jsonb) from public,anon,authenticated;

create or replace function private.collab_review_action(actor bigint, old jsonb, body jsonb, item jsonb)
returns void language plpgsql set search_path=pg_catalog as $$
declare
  change jsonb := item->'reviewAction'; origin jsonb; previous text; basis jsonb := change->'basis'; producer jsonb;
begin
  select m into origin from jsonb_array_elements(old->'messages') m, jsonb_array_elements(m#>'{nodeOutput,findings}') f
    where f->'id'=change->'id';
  select coalesce(v#>>'{reviewAction,action}',case when c->>'status' in ('open','recurred') then 'reopen' end)
    into previous from jsonb_array_elements(old->'messages') with ordinality m(v,n)
    left join lateral jsonb_array_elements(v#>'{nodeOutput,rechecks}') c on c->'findingId'=change->'id'
    where v#>'{reviewAction,id}'=change->'id' or c->>'status' in ('open','recurred') order by n desc limit 1;
  if origin is null or item->'stageIndex' is distinct from origin->'stageIndex'
    or not coalesce(to_jsonb(actor)=old->'creatorActorId' or
      to_jsonb(actor)=old->'stages'->((origin->>'stageIndex')::int)->'approverId',false) then
    raise exception '[REVIEW_DENIED] 仅发起人或指定审批人可处理评审意见' using errcode='42501';
  end if;
  if old->>'status'='completed' or item->>'type'<>'human'
    or item - array['id','type','actorId','stageIndex','text','createdAt','reviewAction'] <> '{}'
    or jsonb_typeof(change)<>'object' or change - array['id','action','evidence','basis'] <> '{}'
    or (change->>'action'='close')<>(change ? 'basis')
    or coalesce(change->>'action','') not in ('close','withdraw','reopen')
    or (change->>'action'='reopen')<>(coalesce(previous,'reopen')<>'reopen')
    or change->'evidence' is distinct from item->'text' or item->>'text' !~ '[^[:space:]]' or length(item->>'text')>2000
    or body->'messages' is distinct from (old->'messages'||item)
    or (body - array['revision','updatedAt','messages']) is distinct from (old - array['revision','updatedAt','messages']) then
    raise exception '[INVALID_REVIEW] 评审状态或处理依据无效';
  end if;
  if change->>'action'='close' then
    select m into producer from jsonb_array_elements(old->'messages') m,jsonb_array_elements(origin#>'{nodeOutput,findings}') f
      where f->'id'=change->'id' and m->'id'=f->'inputId';
    if not private.collab_review_quote(old,producer,basis) then
      raise exception '[INVALID_REVIEW] 请关联当前版本和解决依据原文';
    end if;
  end if;
end$$;
revoke all on function private.collab_review_action(bigint,jsonb,jsonb,jsonb) from public,anon,authenticated;

create or replace function private.collab_node_message(t bigint, actor bigint, old jsonb, body jsonb, leased boolean, item jsonb)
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
    or jsonb_typeof(result) is distinct from 'object' or result - array['name','body','inputs','findings','decisions','rechecks'] <> '{}'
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
  if result ? 'rechecks' then
    if policy->'review' is distinct from 'true' or jsonb_typeof(result->'rechecks')<>'array'
      or jsonb_array_length(result->'rechecks')>50 then raise exception '[INVALID_OUTPUT] 复核记录无效'; end if;
    for row in select value from jsonb_array_elements(result->'rechecks') loop
      select m into input from jsonb_array_elements(old->'messages') v,jsonb_array_elements(v#>'{nodeOutput,findings}') f,
        jsonb_array_elements(old->'messages') m where v->'stageIndex'=item->'stageIndex'
          and f->'id'=row->'findingId' and m->'id'=f->'inputId';
      if row - array['inputId','documentId','quote','findingId','status','evidence'] <> '{}'
        or not expected @> jsonb_build_array(row->'inputId') or input is null
        or coalesce(row->>'status','') not in ('open','recurred','resolved')
        or jsonb_typeof(row->'evidence') is distinct from 'string' or row->>'evidence' !~ '[^[:space:]]'
        or length(row->>'evidence')>1200 or not private.collab_review_quote(old,input,row - array['findingId','status','evidence'])
        or (select count(*) from jsonb_array_elements(result->'rechecks') c where c->'findingId'=row->'findingId')<>1
        then raise exception '[INVALID_OUTPUT] 复核须逐项引用当前版本原文'; end if;
    end loop;
  end if;
  for row in select value from jsonb_array_elements(result->'decisions') loop
    if jsonb_typeof(row)<>'object' or row - array['cardId','questionId','clause','acceptance'] <> '{}'
      or jsonb_typeof(row->'clause') is distinct from 'string' or row->>'clause' !~ '[^[:space:]]'
      or length(row->>'clause')>1200
      or (case when node->>'slot'='clarifier' then not exists(
        select 1 from jsonb_array_elements(body->'docs') d,jsonb_array_elements(d->'baseline') r,
          jsonb_array_elements_text(d->'acceptance') ac
        where d->'id'=item->'docId' and d->>'kind'='requirement' and r->>'revisedBy'=''
          and position(row->>'clause' in r->>'text')>0 and jsonb_typeof(row->'acceptance')='string'
          and row->>'acceptance' ~ '[^[:space:]]' and length(row->>'acceptance')<=1200
          and position(row->>'acceptance' in ac)>0)
        else row ? 'acceptance' or position(row->>'clause' in result->>'body')=0 end)
      or not exists(select 1 from jsonb_array_elements(old->'messages') m,jsonb_array_elements(m->'answers') a
        where m->'answerTo'=row->'cardId' and a->'id'=row->'questionId'
        and private.collab_question_prior(old,(item->>'stageIndex')::int,jsonb_build_object(
          'cardId',row->'cardId','questionId',row->'questionId','answerId',m->'id')))
      or (select count(*) from jsonb_array_elements(result->'decisions') d
        where d->'cardId'=row->'cardId' and d->'questionId'=row->'questionId')<>1 then
      raise exception '[INVALID_OUTPUT] 答复条款缺少有效题单或正文依据';
    end if;
  end loop;
end$$;
revoke all on function private.collab_node_message(bigint,bigint,jsonb,jsonb,boolean,jsonb) from public,anon,authenticated;
