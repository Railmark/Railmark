-- A changed answer on a reconfirmation card rewinds only to its original
-- producer. A new answer cannot name a different stage or bypass other gates.
create function private.collab_reconfirmed_answer(old jsonb, body jsonb)
returns boolean language sql stable set search_path=pg_catalog as $$
  select coalesce(old#>>'{gate,kind}' in ('question','redteam') and body->>'status'='running' and not body ? 'gate'
    and body#>'{messages,-1,returnTo}'=body->'stageIndex' and body#>'{messages,-1,answerTo}'=old#>'{gate,id}'
    and (body->>'stageIndex')::int=(select min(least((c->>'stageIndex')::int,(m->>'returnTo')::int))
      from jsonb_array_elements(old->'messages') card,jsonb_array_elements(card->'questions') q,
        jsonb_array_elements(old->'messages') c,jsonb_array_elements(old->'messages') m,jsonb_array_elements(m->'answers') a,
        jsonb_array_elements(body->'messages') r,jsonb_array_elements(r->'answers') reply
      where card->'id'=old#>'{gate,id}' and q ? 'prior'
        and c->'id'=q#>'{prior,cardId}' and m->'id'=q#>'{prior,answerId}' and a->'id'=q#>'{prior,questionId}'
        and r->'answerTo'=card->'id' and reply->'id'=q->'id' and reply->'answer'<>a->'answer'),false)
$$;
revoke all on function private.collab_reconfirmed_answer(jsonb,jsonb) from public,anon,authenticated;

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
        and not private.collab_reconfirmed_answer(old,body)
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
  if item#>'{answers,0}' ? 'revisionOf' and private.collab_answer_revision(actor,old,body,leased) then return; end if;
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
      if jsonb_typeof(q)<>'object' or q - array['id','question','options','multiple','dependsOn','when','why','topic','reconfirm','prior']<>'{}'
        or (q ? 'topic' and (jsonb_typeof(q->'topic')<>'string' or btrim(q->>'topic')='' or length(q->>'topic')>128))
        or (q ? 'reconfirm' and jsonb_typeof(q->'reconfirm')<>'boolean')
        or (q ? 'prior' and not private.collab_question_prior(old,stage,q->'prior'))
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
  if not skipped_answer and not incomplete and private.collab_reconfirmed_answer(old,body) then return; end if;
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
