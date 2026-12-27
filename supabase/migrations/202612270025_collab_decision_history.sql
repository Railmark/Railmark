-- A revised answer is a new human entry, linked to the previous reply. Only
-- the answering member may reopen the affected path, under the current lease.
create function private.collab_answer_revision(actor bigint, old jsonb, body jsonb, leased boolean)
returns boolean language plpgsql stable set search_path=pg_catalog as $$
declare
  note jsonb := body#>'{messages,-1}';
  answer jsonb := note#>'{answers,0}';
  card jsonb; previous jsonb; original jsonb;
  gate jsonb := old->'gate';
  target int;
begin
  if not coalesce(answer ? 'revisionOf',false) then return false; end if;
  select v into card from jsonb_array_elements(old->'messages') v
    where v->'id'=note->'answerTo' and v ? 'questions';
  select m,a into previous,original from jsonb_array_elements(old->'messages') with ordinality entries(m,n),
    jsonb_array_elements(m->'answers') a
    where m->'answerTo'=note->'answerTo' and a->'id'=answer->'id' order by n desc limit 1;
  target := least((card->>'stageIndex')::int,(previous->>'returnTo')::int);
  if not leased or card is null or previous is null or old->>'status'='completed'
    or gate ?| array['verification','contract'] or (gate is not null and gate->>'ownerActorId' is distinct from actor::text)
    or exists(select 1 from jsonb_array_elements(old->'messages') m where m->'id'=gate->'id' and m ? 'questions')
    or previous->>'actorId' is distinct from actor::text or answer->'revisionOf' is distinct from previous->'id'
    or note->>'actorId' is distinct from actor::text or note->>'type' is distinct from 'human'
    or note->'stageIndex' is distinct from old->'stageIndex' or note->'returnTo' is distinct from to_jsonb(target)
    or body->'stageIndex' is distinct from to_jsonb(target) or body->>'status' is distinct from 'running' or body ? 'gate'
    or note - array['id','actorId','type','text','createdAt','stageIndex','returnTo','answerTo','answers'] <> '{}'
    or jsonb_typeof(note->'answers') is distinct from 'array' or jsonb_array_length(note->'answers')<>1
    or answer - array['id','answer','revisionOf'] <> '{}' or jsonb_typeof(answer->'answer') is distinct from 'string'
    or answer->>'answer' !~ '[^[:space:]]' or length(answer->>'answer')>8000
    or original->'answer'=answer->'answer' or coalesce(btrim(note->>'text'),'')=''
    or body->'messages' is distinct from old->'messages'||note
    or (body - array['gate','stageIndex','status','messages','updatedAt','revision']) is distinct from
       (old - array['gate','stageIndex','status','messages','updatedAt','revision'])
    or exists(select 1 from jsonb_array_elements(old->'messages') m,jsonb_array_elements(m->'questions') q
      where q#>'{prior,answerId}'=previous->'id' and q#>'{prior,questionId}'=answer->'id' and exists(
       select 1 from jsonb_array_elements(old->'messages') r,jsonb_array_elements(r->'answers') a
       where r->'answerTo'=m->'id' and a->'id'=q->'id')) then
    raise exception '[INVALID_ANSWERS] 当前无法修改此答复';
  end if;
  return true;
end$$;
revoke all on function private.collab_answer_revision(bigint,jsonb,jsonb,boolean) from public,anon,authenticated;

alter function private.collab_decision(bigint,bigint,jsonb,jsonb,boolean) rename to collab_decision_before_history;
create function private.collab_decision(t bigint, actor bigint, old jsonb, body jsonb, leased boolean)
returns void language plpgsql set search_path=pg_catalog as $$
begin
  if jsonb_array_length(body->'messages')>jsonb_array_length(old->'messages')
    and private.collab_answer_revision(actor,old,body,leased) then return; end if;
  perform private.collab_decision_before_history(t,actor,old,body,leased);
end$$;
revoke all on function private.collab_decision(bigint,bigint,jsonb,jsonb,boolean) from public,anon,authenticated;

-- Reconfirmation refers to an existing decision on a declared ancestor path.
create function private.collab_question_prior(old jsonb, stage int, prior jsonb)
returns boolean language sql stable set search_path=pg_catalog as $$
  with recursive nodes as (
    select n-1 as pos,v as node from jsonb_array_elements(old->'stages') with ordinality s(v,n)
  ), ancestors as (
    select * from nodes where pos=stage
    union select a.* from nodes a join ancestors b on b.node->'inputs' @> jsonb_build_array(a.node->'id')
  )
  select jsonb_typeof(prior)='object' and prior - array['cardId','questionId','answerId']='{}'
    and exists(select 1 from jsonb_array_elements(old->'messages') c,jsonb_array_elements(old->'messages') m,
      jsonb_array_elements(m->'answers') a
      where c->'id'=prior->'cardId' and c ? 'questions' and m->'answerTo'=c->'id'
        and m->'id'=prior->'answerId' and a->'id'=prior->'questionId' and m->>'type'='human'
        and (not old ? 'workflowSnapshot' or exists(select 1 from ancestors where pos::text in (c->>'stageIndex',m->>'returnTo'))))
$$;
revoke all on function private.collab_question_prior(jsonb,int,jsonb) from public,anon,authenticated;
