-- Historical sources stay immutable. Missing scope is not equal to an empty scope.
-- A change to the shared submission invalidates draft answers as well as signed ones.
create or replace function private.question_patch(t bigint, prev jsonb, c jsonb, signer bigint, signer_name text, source_changed boolean default false)
returns jsonb language plpgsql set search_path=pg_catalog,public as $$
declare items jsonb:=c->'questions'; q jsonb; oldq jsonb; orig jsonb; input jsonb; result jsonb:='[]';
 act text:=c->>'action'; ans text; partial boolean; fields text[]:=array['question','impact','suggestion','required'];
begin
 if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items)=0 then raise exception '问题不能为空'; end if;
 if (select count(distinct value->>'id') from jsonb_array_elements(items))<>jsonb_array_length(items)
 or exists(select 1 from jsonb_array_elements(items) where coalesce(trim(value->>'id'),'')='' or coalesce(trim(value->>'question'),'')=''
   or jsonb_typeof(value->'required') is distinct from 'boolean') then raise exception '问题 ID 重复或缺少必填信息';end if;
 if act<>'submit' and jsonb_array_length(items)<>jsonb_array_length(prev) then raise exception '问题数量已变化';end if;
 partial:=exists(select 1 from jsonb_array_elements(items) where value->>'needsRevision'='true');
 for q in select value from jsonb_array_elements(case when act='submit' then items else prev end) loop
  select value into oldq from jsonb_array_elements(prev) where value->>'id'=q->>'id';
  select value into input from jsonb_array_elements(items) where value->>'id'=q->>'id';
  if (input->>'revision')::int is distinct from coalesce((oldq->>'revision')::int,0) then raise exception '问题修订冲突';end if;
  orig:=jsonb_build_object('id',input->>'id','question',input->>'question','impact',coalesce(input->>'impact',''),
    'suggestion',coalesce(input->>'suggestion',''),'required',input->'required');
  if act='submit' then
   if oldq is null and exists(select 1 from handoff_events e,jsonb_array_elements(e.body->'questions') x
    where e.team_id=t and x->>'id'=q->>'id') then raise exception '问题 ID 已使用';end if;
   if oldq @> orig and not (source_changed and coalesce(oldq->>'answer','')<>'') then q:=oldq||'{"needsRevision":false}';
   else
    ans:=coalesce(nullif(oldq->>'answer',''),oldq->>'previousAnswer','');
    q:=orig||jsonb_build_object('revision',coalesce((oldq->>'revision')::int,0)+1,'answer','','previousAnswer',ans,
      'previousSource',case when coalesce(oldq->>'answer','')='' then oldq->'previousSource' else jsonb_build_object(
        'actorId',oldq->'answerActorId','actorName',oldq->'answerActorName','at',oldq->'answerAt','revision',oldq->'revision','state',oldq->'answerState') end,
      'answerState',case when ans='' then 'empty' else 'invalid' end);
   end if;
  else
   if not oldq @> orig then raise exception '问题错位';end if;
   ans:=trim(coalesce(input->>'answer',''));
   if act='confirm' and (oldq->>'required')::boolean and ans='' then raise exception '必答项仍有未填结论';end if;
   q:=oldq||jsonb_build_object('needsRevision',act='return' and (not partial or coalesce(input->>'needsRevision','')='true'));
   if act='confirm' or ans<>oldq->>'answer' then
    q:=q||jsonb_build_object('answer',ans,'answerActorId',signer,'answerActorName',signer_name,'answerAt',now(),
     'answerState',case when ans='' then case when coalesce(oldq->>'previousAnswer','')='' then 'empty' else 'invalid' end
       when act='confirm' then 'confirmed' else 'draft' end);
   end if;
  end if;
  result:=result||jsonb_build_array(q);
 end loop;
 return result;
end $$;

create or replace function private.split_source(t bigint,r bigint) returns jsonb language sql stable set search_path=pg_catalog,public as $$
 select jsonb_build_object('implementation',p.implementation,'scope',p.scope,'acceptance',p.acceptance,'children',
 coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'implementation',implementation,'scope',scope,'acceptance',acceptance) order by id)
 from requirements where team_id=t and parent_id=r),'[]')) from requirements p where p.id=r and p.team_id=t
$$;
