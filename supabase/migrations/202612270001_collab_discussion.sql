create or replace function private.collab_guard(t bigint, actor bigint, old jsonb, body jsonb, leased boolean)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  key text; item jsonb; i int; gate jsonb := old->'gate'; decision jsonb := body->'override';
  req bigint := (body->>'requirementId')::bigint;
begin
  if jsonb_typeof(body) is distinct from 'object' or octet_length(body::text)>4194304
     or body - array['id','requirementId','requirementKey','name','workflowId','stages','stageIndex','status',
       'gate','messages','docs','comments','assets','updatedAt','revision','runId','override'] <> '{}'
     or coalesce(btrim(body->>'name'),'')='' or coalesce(body->>'status','') not in ('running','blocked','completed','failed')
     or jsonb_typeof(body->'stages') is distinct from 'array' or coalesce((body->>'stageIndex')::int,-1)<0
     or (body->>'stageIndex')::int >= jsonb_array_length(body->'stages')
     or (body->>'status'='blocked') <> (body ? 'gate') then
    raise exception '[INVALID_SESSION] 协作会话结构无效';
  end if;
  perform private.workflow_scan_safe(body);
  if body::text ~* $re$("((thinking|reasoning|source|sourcecode|delta|toolcalls|diffpreview|credentials|secret|token|local_only|events|raw|payload|visibility))"\s*:|local_only|thinking\.delta|stream\.delta|tool\.(start|update|end)|\x60\x60\x60|~~~|data:|sb_secret_|xai-|ya29\.|npm_|hf_|pypi-|(?:secret|password|token|cookie|api[-_ ]?key|client[-_ ]?secret|pwd|口令|凭据|密码|密钥)["']?\s*[:=：]|(?:^|\\n|")\s*(?:import|export|package|func|function|class|let|const|var|def|#include)\s+[a-zA-Z_$])$re$ then
    raise exception '[FORBIDDEN_CONTENT] 协作内容含本机明细、源码或凭据';
  end if;
  foreach key in array array['messages','docs','comments','assets'] loop
    if jsonb_typeof(body->key) is distinct from 'array' then raise exception '[INVALID_SESSION] 协作历史结构无效'; end if;
    if exists(select 1 from jsonb_array_elements(old->key) with ordinality e(v,n)
      where v is distinct from (body->key)->(n::int-1)) then
      raise exception '[HISTORY_CHANGED] 协作历史不可覆盖';
    end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(body->'stages') s where s - array['title','slot','actorId'] <> '{}')
    or exists(select 1 from jsonb_array_elements(body->'messages') m where m - array[
      'id','type','actorId','text','createdAt','options','unverifiedItems','docId','stageIndex','canceled','returnTo','commentIndex','contractApproval','reviewedDocId','retestBasis',
      'questions','questionDocId','answerTo','answers','consultationId','recipients','referenceId','batchEnd'] <> '{}')
    or exists(select 1 from jsonb_array_elements(body->'comments') c where c - array[
      'docId','anchor','text','actorId','createdAt'] <> '{}')
    or exists(select 1 from jsonb_array_elements(body->'assets') a where a - array['name','kind','url'] <> '{}')
    or exists(select 1 from jsonb_array_elements(body->'docs') d where d - array[
      'id','kind','version','title','summary','markdown','actorId','createdAt','baseline','acceptance','sourceAcceptanceHash','requirementDocId','planDocId','requirementRevision','retestRequired'] <> '{}')
    or exists(select 1 from jsonb_array_elements(body->'docs') d, jsonb_array_elements(d->'baseline') b
      where b - array['text','origin','revisedBy'] <> '{}')
    or (body->'gate') - array['id','kind','ownerActorId','reason','contract','verification'] <> '{}'
    or decision - array['actorId','reason','gateId'] <> '{}' then
    raise exception '[FORBIDDEN_CONTENT] 协作内容包含未授权字段';
  end if;
  if exists(select 1 from jsonb_array_elements(body->'docs') d where jsonb_typeof(d->'markdown') is distinct from 'string')
     or exists(select 1 from jsonb_array_elements(body->'messages') m where jsonb_typeof(m->'text') is distinct from 'string')
     or exists(select 1 from jsonb_array_elements(body->'assets') a where coalesce(a->>'url','') !~ '^https://') then
    raise exception '[FORBIDDEN_CONTENT] 仅可共享纯文本和 HTTPS 资料链接';
  end if;
  if old is null then
    if body->>'status'<>'running' or body ? 'override' or body->>'stageIndex'<>'0' or jsonb_array_length(body->'docs')<>0
      or jsonb_array_length(body->'messages')<>0 or jsonb_array_length(body->'comments')<>0 then
      raise exception '[INVALID_SESSION] 协作初始状态无效';
    end if;
  elsif (body->>'stageIndex')::int>(old->>'stageIndex')::int+1
    or (body->>'status'='completed' and (body->>'stageIndex')::int<>jsonb_array_length(body->'stages')-1) then
    raise exception '[INVALID_SESSION] 不可跳过前置节点';
  elsif gate is not null and gate=body->'gate' and body->'stageIndex' is distinct from old->'stageIndex' then
    raise exception '[GATE_LOCKED] 决策门未解除，不可变更当前阶段';
  elsif old->'stages' is distinct from body->'stages' or old->'workflowId' is distinct from body->'workflowId' then
    raise exception '[INVALID_SESSION] 编排配置已冻结';
  elsif not leased and (body - array['revision','name','updatedAt','comments','messages']) is distinct from
       (old - array['revision','name','updatedAt','comments','messages']) then
    raise exception '[LEASE_REQUIRED] 需要执行租约';
  end if;
  if body->>'status'='completed' and old->>'status'<>'completed' and
    exists(select 1 from jsonb_array_elements(body->'stages') s where s->>'slot'='tester') then
    select v into item from jsonb_array_elements(body->'docs') with ordinality d(v,n)
      where v->>'kind'='report' order by n desc limit 1;
    if not private.collab_report_current(body,item)
      then raise exception '[STALE_REPORT] 验收依据已变化，请重新测试'; end if;
  end if;
  if gate is not null and gate=body->'gate' and gate->>'ownerActorId' is distinct from actor::text
    and (old->'runId' is distinct from body->'runId' or old->'docs' is distinct from body->'docs') then
    raise exception '[GATE_DENIED] 请由当前责任人发起修订' using errcode='42501';
  end if;
  if gate is distinct from body->'gate' or old->'override' is distinct from decision then
    if decision is distinct from old->'override' then
      if gate->>'kind' is distinct from 'redteam' or body ? 'gate'
        or (body->>'stageIndex')::int<>(old->>'stageIndex')::int+1 or decision->>'gateId' is distinct from gate->>'id'
        or decision->>'actorId' is distinct from actor::text or coalesce(btrim(decision->>'reason'),'')=''
        or not (private.is_team_admin(t) or exists(select 1 from public.requirements where team_id=t and id=req and product_actor_id=actor)) then
        raise exception '[OVERRIDE_DENIED] 仅管理员或产品确认人可裁定放行' using errcode='42501';
      end if;
    elsif gate is not null and gate->>'ownerActorId' is distinct from actor::text then
      raise exception '[GATE_DENIED] 仅指定责任人可拍板' using errcode='42501';
    elsif gate->>'kind'='redteam' and (body->>'stageIndex')::int>(old->>'stageIndex')::int then
      raise exception '[REDTEAM_LOCKED] 红队审核未通过';
    end if;
  end if;
  if body ? 'gate' and (coalesce(body#>>'{gate,kind}','') not in ('question','redteam','acceptance')
    or coalesce(body#>>'{gate,id}','')='' or not exists(select 1 from public.team_actors
       where team_id=t and id=(body#>>'{gate,ownerActorId}')::bigint and kind='human' and enabled)) then
    raise exception '[INVALID_GATE] 决策门责任人无效';
  end if;
  for item in select value from jsonb_array_elements(body->'stages') loop
    if not exists(select 1 from public.team_actors where team_id=t and id=(item->>'actorId')::bigint) then
      raise exception '[INVALID_ACTOR] 阶段成员不属于当前团队';
    end if;
  end loop;
  for i in coalesce(jsonb_array_length(old->'messages'),0)..jsonb_array_length(body->'messages')-1 loop
    item := body->'messages'->i;
    if coalesce(item->>'type','') not in ('human','plan','summary','failed','question')
       or coalesce(item->>'id','')='' or coalesce((item->>'stageIndex')::int,-1)<0
       or (item->>'stageIndex')::int >= jsonb_array_length(body->'stages')
       or (item->>'type'<>'human' and item->>'actorId' is distinct from body->'stages'->((item->>'stageIndex')::int)->>'actorId'
         and (item->>'type'<>'question' or item->>'actorId' is distinct from actor::text))
       or (item ? 'commentIndex' and (item->>'type' not in ('plan','failed','summary') or coalesce((item->>'commentIndex')::int,-1)<0
          or (item->>'commentIndex')::int>=jsonb_array_length(body->'comments')))
       or (item ? 'returnTo' and (item->>'type'<>'human' or item->>'returnTo' is distinct from body->>'stageIndex'
          or (item->>'returnTo')::int>(old->>'stageIndex')::int))
       or (item ? 'contractApproval' and (item->>'type'<>'human' or not leased or body ? 'gate'
          or gate->>'ownerActorId' is distinct from actor::text or gate->>'kind' is distinct from 'question'
          or gate->>'contract' is distinct from item->>'contractApproval'
          or item->>'stageIndex' is distinct from old->>'stageIndex' or coalesce(item->>'contractApproval','') not in ('shared','delivery')
          or old->'stages'->((old->>'stageIndex')::int)->>'slot' is distinct from
            (case when item->>'contractApproval'='shared' then 'contract' else 'coder' end)))
       or (item->>'type'='human' and item->>'actorId' is distinct from actor::text)
       or (item->>'type'<>'human' and not leased)
       or (item->>'type'='summary' and jsonb_typeof(item->'unverifiedItems') is distinct from 'array') then
      raise exception '[INVALID_MESSAGE] 协作消息无效';
    end if;
    perform private.collab_discussion(t,actor,old,body,leased,item);
  end loop;
  for i in coalesce(jsonb_array_length(old->'docs'),0)..jsonb_array_length(body->'docs')-1 loop
    item := body->'docs'->i;
    if coalesce(item->>'kind','') not in ('requirement','plan','report') or coalesce(item->>'id','')=''
       or coalesce(item->>'markdown','')='' or coalesce(item->>'actorId','')=''
       or (item->>'actorId' is distinct from body->'stages'->((old->>'stageIndex')::int)->>'actorId' and (
          ((body->'stageIndex' is distinct from old->'stageIndex' or body->'gate' is distinct from gate)
            and not private.collab_revisiting(old,body,actor))
          or not exists(select 1 from jsonb_array_elements(old->'docs') d where d->>'kind'=item->>'kind')
          or not exists(select 1 from jsonb_array_elements(body->'messages') with ordinality m(v,n)
            where n>jsonb_array_length(old->'messages') and v->>'type'='summary' and v->>'docId'=item->>'id'
              and v->>'actorId'=item->>'actorId' and (v->>'stageIndex')::int<(old->>'stageIndex')::int)))
       or (item->>'kind'='report' and position('未核对项' in item->>'markdown')=0)
       or item->>'version' is distinct from
       (select count(*)::text from jsonb_array_elements(body->'docs') with ordinality d(v,n)
        where n<=i+1 and v->>'kind'=item->>'kind') then
      raise exception '[INVALID_DOC] 文档版本无效';
    end if;
  end loop;
  perform private.collab_check_basis(old,body);
  for i in coalesce(jsonb_array_length(old->'comments'),0)..jsonb_array_length(body->'comments')-1 loop
    item := body->'comments'->i;
    if item->>'actorId' is distinct from actor::text or not exists(select 1 from jsonb_array_elements(body->'docs') d
      where d->>'id'=item->>'docId') then raise exception '[INVALID_COMMENT] 批注身份或文档无效'; end if;
  end loop;
end$$;
revoke all on function private.collab_guard(bigint,bigint,jsonb,jsonb,boolean) from public,anon,authenticated;

-- Only the message suffix can introduce new fields. Never use consultation
-- messages as review, contract or delivery evidence.
create function private.collab_discussion(t bigint, actor bigint, old jsonb, body jsonb, leased boolean, item jsonb)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  card jsonb; q jsonb; answer jsonb;
  latest_id text; incomplete boolean; skipped_answer boolean;
  stage int := (item->>'stageIndex')::int;
  count_new int := jsonb_array_length(body->'messages') - jsonb_array_length(old->'messages');
begin
  if jsonb_typeof(item->'id') is distinct from 'string' or
    (select count(*) from jsonb_array_elements(body->'messages') m where m->>'id'=item->>'id')<>1
    or (item ? 'batchEnd' and (item->'batchEnd' is distinct from 'true' or item->>'type'<>'summary'
      or item ?| array['commentIndex','consultationId'] or item->>'stageIndex' is distinct from old->>'stageIndex'))
    or (item ?| array['recipients','referenceId'] and not item ? 'consultationId')
    or (item ? 'questionDocId' and not item ? 'questions') then
    raise exception '[INVALID_MESSAGE] 协作讨论字段无效';
  end if;
  if item ? 'consultationId' then
    if jsonb_typeof(item->'consultationId') is distinct from 'string' or btrim(item->>'consultationId')=''
      or item ?| array['questions','questionDocId','answers','answerTo','reviewedDocId','docId','retestBasis',
        'contractApproval','returnTo','commentIndex','batchEnd']
      or old->>'status'='completed' or count_new<>1
      or (old ? 'gate' and old#>>'{gate,ownerActorId}' is distinct from actor::text)
      or (body - array['messages','revision','updatedAt','runId']) is distinct from
         (old - array['messages','revision','updatedAt','runId']) then
      raise exception '[INVALID_CONSULTATION] 咨询不可改变协作进度';
    end if;
    if item->>'type'='human' then
      if item->'id' is distinct from item->'consultationId' or item->>'stageIndex' is distinct from old->>'stageIndex'
        or jsonb_typeof(item->'recipients') is distinct from 'array' or jsonb_array_length(item->'recipients')=0
        or (select count(distinct r) from jsonb_array_elements(item->'recipients') r)<>jsonb_array_length(item->'recipients')
        or exists(select 1 from jsonb_array_elements(item->'recipients') r where jsonb_typeof(r)<>'number'
          or r::text !~ '^[0-9]+$' or not exists(select 1 from public.team_actors a
            where a.team_id=t and a.enabled and a.kind='bot' and a.id::text=old->'stages'->(r::text::int)->>'actorId'))
        or (item ? 'referenceId' and (jsonb_typeof(item->'referenceId') is distinct from 'string'
          or not exists(select 1 from jsonb_array_elements(old->'messages') m
            where m->'id'=item->'referenceId' and m->>'type'='summary'))) then
        raise exception '[INVALID_CONSULTATION] 咨询对象或引用无效';
      end if;
    elsif item->>'type' not in ('plan','summary','failed') or item ?| array['recipients','referenceId']
      or (item->>'type'<>'plan' and (old#>'{messages,-1,consultationId}' is distinct from item->'consultationId'
        or old#>>'{messages,-1,type}' is distinct from 'plan'
        or old#>'{messages,-1,stageIndex}' is distinct from item->'stageIndex'))
      or exists(select 1 from jsonb_array_elements(old->'messages') m where m->>'type'='summary'
        and m->'consultationId'=item->'consultationId' and m->'stageIndex'=item->'stageIndex')
      or not exists(select 1 from jsonb_array_elements(old->'messages') with ordinality m(v,n)
        where v->>'type'='human' and v->'id'=item->'consultationId' and v->>'actorId'=actor::text
          and v->'consultationId'=item->'consultationId' and v->'recipients' @> jsonb_build_array(stage)
          and v->>'stageIndex'=old->>'stageIndex'
          and not exists(select 1 from jsonb_array_elements(old->'messages') with ordinality later(msg,pos)
            where pos>n and coalesce(btrim(msg->>'consultationId'),'')=''))
      or not exists(select 1 from public.team_actors a where a.team_id=t and a.enabled and a.kind='bot'
        and a.id::text=item->>'actorId') then
      raise exception '[INVALID_CONSULTATION] 仅受邀成员可回复';
    end if;
    return;
  end if;
  if not item ?| array['questions','answerTo','answers'] then return; end if;
  select v->>'id' into latest_id from jsonb_array_elements(body->'docs') with ordinality d(v,n)
    where v->>'kind'='requirement' order by n desc limit 1;
  if item ? 'questions' then
    if item->>'type'<>'question' or item ?| array['answerTo','answers','reviewedDocId','docId','retestBasis']
      or body#>>'{gate,id}' is distinct from item->>'id' or body#>>'{gate,kind}' not in ('question','redteam')
      or item->>'stageIndex' is distinct from body->>'stageIndex' or body->'stageIndex' is distinct from old->'stageIndex'
      or item->>'actorId' is distinct from body->'stages'->stage->>'actorId'
      or item->>'questionDocId' is distinct from latest_id or (item ? 'questionDocId' and jsonb_typeof(item->'questionDocId')<>'string')
      or jsonb_typeof(item->'questions') is distinct from 'array' or jsonb_array_length(item->'questions') not between 1 and 100
      or (select count(distinct v->>'id') from jsonb_array_elements(item->'questions') v)<>jsonb_array_length(item->'questions') then
      raise exception '[INVALID_QUESTIONS] 题单与当前门禁不一致';
    end if;
    for q in select value from jsonb_array_elements(item->'questions') loop
      if jsonb_typeof(q)<>'object' or q - array['id','question','options','multiple','dependsOn','when','why']<>'{}'
        or jsonb_typeof(q->'id') is distinct from 'string' or length(q->>'id')>128 or q->>'id' ~ E'[\\r\\n]'
        or jsonb_typeof(q->'question') is distinct from 'string' or btrim(q->>'question')='' or btrim(q->>'id')=''
        or (q ? 'why' and (jsonb_typeof(q->'why')<>'string' or btrim(q->>'why')=''))
        or (q ? 'multiple' and (jsonb_typeof(q->'multiple')<>'boolean' or (q->>'multiple'='true' and not q ? 'options')))
        or (q ? 'options' and (jsonb_typeof(q->'options')<>'array' or jsonb_array_length(q->'options') not between 1 and 100))
        or (q ? 'dependsOn' and (jsonb_typeof(q->'dependsOn')<>'array' or jsonb_array_length(q->'dependsOn')>100))
        or (select count(distinct e) from jsonb_array_elements(q->'options') e)<>jsonb_array_length(q->'options')
        or (select count(distinct e) from jsonb_array_elements(q->'dependsOn') e)<>jsonb_array_length(q->'dependsOn')
        or exists(select 1 from jsonb_array_elements(coalesce(q->'options','[]') || coalesce(q->'dependsOn','[]')) e
          where jsonb_typeof(e)<>'string' or btrim(e#>>'{}')='' or e#>>'{}' ~ E'[\\r\\n]')
        or exists(select 1 from jsonb_array_elements_text(q->'dependsOn') dep where dep=q->>'id'
          or not exists(select 1 from jsonb_array_elements(item->'questions') parent where parent->>'id'=dep))
        or (q ? 'when' and (jsonb_typeof(q->'when')<>'object' or (q->'when') - array['id','option']<>'{}'
          or not coalesce(q->'dependsOn','[]') @> jsonb_build_array(q#>'{when,id}') or not exists(
          select 1 from jsonb_array_elements(item->'questions') parent
          where parent->'id'=q#>'{when,id}' and parent->'id'<>q->'id' and parent->'options' @> jsonb_build_array(q#>'{when,option}')))) then
        raise exception '[INVALID_QUESTIONS] 题目格式或依赖无效';
      end if;
    end loop;
    if exists(with recursive edges as (
      select v->>'id' as child, parent from jsonb_array_elements(item->'questions') v,
        jsonb_array_elements_text(v->'dependsOn') parent
    ), links(child,parent) as (
      select * from edges union select l.child,e.parent from links l join edges e on e.child=l.parent
    ) select 1 from links where child=parent) then
      raise exception '[INVALID_QUESTIONS] 题目存在循环依赖';
    end if;
    return;
  end if;
  select v into card from jsonb_array_elements(old->'messages') v where v->'id'=item->'answerTo';
  if not leased or item->>'type'<>'human' or count_new<>1 or item->>'stageIndex' is distinct from old->>'stageIndex'
    or old#>>'{gate,ownerActorId}' is distinct from actor::text or old#>'{gate,id}' is distinct from item->'answerTo'
    or jsonb_typeof(item->'answerTo') is distinct from 'string' or card->>'type' is distinct from 'question'
    or not card ? 'questions' or card->>'questionDocId' is distinct from latest_id
    or card->>'stageIndex' is distinct from old->>'stageIndex' or old->'docs' is distinct from body->'docs'
    or item ?| array['reviewedDocId','docId','contractApproval','retestBasis']
    or (body ? 'gate' and body->'gate' is distinct from old->'gate')
    or (not body ? 'gate' and (body->>'status'<>'running' or (body->>'stageIndex')::int>stage))
    or jsonb_typeof(item->'answers') is distinct from 'array' or jsonb_array_length(item->'answers') not between 1 and 2
    or (select count(distinct v->>'id') from jsonb_array_elements(item->'answers') v)<>jsonb_array_length(item->'answers') then
    raise exception '[INVALID_ANSWERS] 题单已更新或无权答复';
  end if;
  for answer in select value from jsonb_array_elements(item->'answers') loop
    if jsonb_typeof(answer)<>'object' or answer - array['id','answer']<>'{}'
      or jsonb_typeof(answer->'answer') is distinct from 'string' or answer->>'answer' !~ '[^[:space:]]'
      or length(answer->>'answer')>8000
      or not exists(select 1 from jsonb_array_elements(card->'questions') v where v->'id'=answer->'id')
      or exists(select 1 from jsonb_array_elements(card->'questions') v, jsonb_array_elements(v->'dependsOn') dep
        where v->'id'=answer->'id' and not exists(select 1 from jsonb_array_elements(old->'messages') m,
          jsonb_array_elements(m->'answers') a where m->'answerTo'=item->'answerTo' and a->'id'=dep))
      or exists(select 1 from jsonb_array_elements(old->'messages') m, jsonb_array_elements(m->'answers') a
        where m->'answerTo'=item->'answerTo' and a->'id'=answer->'id') then
      raise exception '[INVALID_ANSWERS] 答复无效或重复';
    end if;
  end loop;
  -- Conditional branches are skipped only for an explicit, different choice.
  with recursive rows as (
    select v as question, v->>'id' as id from jsonb_array_elements(card->'questions') v
  ), answers as (
    select a->>'id' as id, a->>'answer' as value from jsonb_array_elements(body->'messages') m,
      jsonb_array_elements(m->'answers') a where m->'answerTo'=item->'answerTo'
  ), skipped(id) as (
    select r.id from rows r join rows p on p.id=r.question#>>'{when,id}' join answers a on a.id=p.id
    cross join lateral (select case when p.question->>'multiple'='true' then string_to_array(a.value,E'\n')
      else array[a.value] end selected) choices
    where p.question->'options' @> to_jsonb(selected) and not r.question#>>'{when,option}'=any(selected)
    union select r.id from rows r join skipped s on r.question->'dependsOn' ? s.id
  )
  select exists(select 1 from rows r where not exists(select 1 from skipped s where s.id=r.id)
    and not exists(select 1 from answers a where a.id=r.id)),
    exists(select 1 from skipped join answers using(id)) into incomplete,skipped_answer;
  if skipped_answer or incomplete <> (body ? 'gate') or (not incomplete and old#>>'{gate,kind}'='redteam'
    and (body->'stages'->((body->>'stageIndex')::int)->>'slot' is distinct from 'clarifier' or not item ? 'returnTo'))
    or (old#>>'{gate,kind}'='question' and body->'stageIndex' is distinct from old->'stageIndex') then
    raise exception '[INVALID_ANSWERS] 题单状态与答复不一致';
  end if;
end$$;
revoke all on function private.collab_discussion(bigint,bigint,jsonb,jsonb,boolean,jsonb) from public,anon,authenticated;
