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
  if nullif(input->>'clause','') is not null then
   orig:=orig||jsonb_build_object('clause',input->>'clause');
  end if;
  if act<>'submit' and (oldq->>'clause') is distinct from (orig->>'clause') then raise exception '验收引用已变化';end if;
  if input ? 'sources' then
   if jsonb_typeof(input->'sources')<>'array' or jsonb_array_length(input->'sources')=0
    or trim(orig->>'impact')='' then raise exception '请核对原评论和适用范围';end if;
   orig:=orig||jsonb_build_object('sources',input->'sources');
  end if;
  if oldq is not null and (oldq->'sources') is distinct from (orig->'sources')
    then raise exception '原评论引用不能更换或移除';end if;
  if act='submit' then
   if oldq is null and exists(select 1 from handoff_events e,jsonb_array_elements(e.body->'questions') x
    where e.team_id=t and x->>'id'=q->>'id') then raise exception '问题 ID 已使用';end if;
   if oldq @> orig and (oldq->>'clause') is not distinct from (orig->>'clause') and not (source_changed and coalesce(oldq->>'answer','')<>'') then q:=oldq||'{"needsRevision":false}';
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

create function private.validate_discussion_sources() returns trigger
language plpgsql set search_path=pg_catalog,public as $$
declare q jsonb;
begin
 if new.body->>'action'<>'submit' then return new; end if;
 for q in select value from jsonb_array_elements(new.body->'questions') loop
  if q ? 'clause' and not exists(select 1 from unnest(string_to_array(new.source->>'acceptance',E'\n')) l
    where trim(l)=q->>'clause') then raise exception '验收引用已变化'; end if;
  if not q ? 'sources' then continue;end if;
  if jsonb_array_length(q->'sources')<>(select count(distinct c.id)
    from jsonb_array_elements(q->'sources') ref
    join requirement_comments c on c.team_id=new.team_id and c.requirement_id=(ref->>'requirementId')::bigint
      and c.id=(ref->>'commentId')::uuid
    join requirements r on r.team_id=c.team_id and r.id=c.requirement_id
    where coalesce(r.parent_id,r.id)=new.requirement_id and r.state<>'canceled'
      and ref=jsonb_build_object('requirementId',r.id,'commentId',c.id))
  then raise exception '评论已失效或不属于该主需求'; end if;
 end loop;
 return new;
end $$;
revoke all on function private.validate_discussion_sources() from public;
create trigger validate_discussion_sources before insert on public.handoff_events
 for each row execute function private.validate_discussion_sources();
