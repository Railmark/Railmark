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
    if body->'gate'=gate or private.collab_revisiting(old,body,(gate->>'ownerActorId')::bigint) then return; end if;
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

create or replace function private.collab_check_basis(old jsonb, body jsonb)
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
    if item ? 'reviewedDocId' and (prev is distinct from reviewer or (stage<>prev+1 and not (stage=prev and coalesce(body#>'{gate,approval}'='true',false)))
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

create or replace function private.collab_discussion(t bigint, actor bigint, old jsonb, body jsonb, leased boolean, item jsonb)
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
      or body#>'{gate,approval}' is not null or body#>'{gate,verification}' is not null or body#>'{gate,contract}' is not null
      or body->'stages'->stage#>'{nodePolicy,questions}'='false'
      or (body ? 'workflowSnapshot' and (body#>>'{gate,kind}'='redteam')<>(body->'stages'->stage->>'slot'='spec_reviewer'))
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
    and not (old ? 'workflowSnapshot' and not (old->'stages'->stage) ? 'rejectTo'
      and body->'stageIndex'=old->'stageIndex' and not item ? 'returnTo')
    and (not item ? 'returnTo' or (case when old ? 'workflowSnapshot'
      then old->'stages'->stage->'rejectTo' is distinct from body->'stages'->((body->>'stageIndex')::int)->'id'
      else body->'stages'->((body->>'stageIndex')::int)->>'slot' is distinct from 'clarifier' end)))
    or (old#>>'{gate,kind}'='question' and body->'stageIndex' is distinct from old->'stageIndex') then
    raise exception '[INVALID_ANSWERS] 题单状态与答复不一致';
  end if;
end$$;
revoke all on function private.collab_discussion(bigint,bigint,jsonb,jsonb,boolean,jsonb) from public,anon,authenticated;
