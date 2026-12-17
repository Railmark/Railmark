create function private.question_patch(t bigint, prev jsonb, c jsonb, signer bigint, signer_name text, source_changed boolean default false)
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
   if oldq @> orig and not (source_changed and oldq->>'answerState'='confirmed') then q:=oldq||'{"needsRevision":false}';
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

create function private.split_source(t bigint,r bigint) returns jsonb language sql stable set search_path=pg_catalog,public as $$
 select jsonb_build_object('implementation',p.implementation,'acceptance',p.acceptance,'children',
 coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'implementation',implementation,'acceptance',acceptance) order by id)
 from requirements where team_id=t and parent_id=r),'[]')) from requirements p where p.id=r and p.team_id=t
$$;

create function private.handoff(t bigint,c jsonb,me bigint) returns void language plpgsql set search_path=pg_catalog,public as $$
declare
 r requirements; last_event handoff_events; prev jsonb; act text:=c->>'action'; status text; rev int; prod bigint; eng bigint;
 who text; src jsonb; questions jsonb; reason text:=trim(coalesce(c->>'reason','')); summary text;
begin
 select * into strict r from requirements where team_id=t and id=(c->>'requirementId')::bigint for update;
 if r.state='canceled' then raise exception '需求已取消';end if;
 perform private.check_open(t,r.version_id);
 select display_name into strict who from team_actors where id=me and team_id=t;
 select * into last_event from handoff_events where team_id=t and requirement_id=r.id order by id desc limit 1;
 prev:=last_event.body;rev:=coalesce((prev->>'revision')::int,0);
 if (c->>'expectedRound')::int is distinct from rev then raise exception '确认修订冲突';end if;
 status:=prev->>'status';
 if status in ('canceled','continued') then status:=null;prev:=null;end if;
 src:=private.split_source(t,r.id);
 prod:=coalesce((prev->>'productActorId')::bigint,r.product_actor_id);
 eng:=coalesce((prev->>'engineerId')::bigint,case when private.valid_actor(t,r.engineer_id,true) then r.engineer_id end,case when private.valid_actor(t,r.assignee_actor_id,true) then r.assignee_actor_id end);
 questions:=prev->'questions';summary:=prev->>'summary';
 if act='transfer' then
  if reason='' then raise exception '请说明转交原因';end if;
  if status is null or not (private.is_team_admin(t) or me is not distinct from prod or me is not distinct from eng) then raise exception '无权转交';end if;
  prod:=coalesce((c->>'productActorId')::bigint,prod);eng:=coalesce((c->>'engineerId')::bigint,eng);
  src:=last_event.source;
  if status='transfer' then status:='returned';end if;
 elsif act='submit' then
  if status is not null and status<>'returned' and src=last_event.source then raise exception '已有进行中的确认';end if;
  if eng is not null and eng<>me then raise exception '仅指定研发可发起';end if;
  eng:=coalesce((c->>'engineerId')::bigint,eng);prod:=coalesce((c->>'productActorId')::bigint,prod);
  if eng is distinct from me then raise exception '仅指定研发可发起';end if;
  if prev is not null and prod is distinct from (prev->>'productActorId')::bigint then raise exception '请先转交确认';end if;
  summary:=trim(c->>'summary');
  if coalesce(summary,'')='' then raise exception '缺少摘要';end if;
  status:='product';rev:=rev+1;
  questions:=private.question_patch(t,questions,c,me,who,src is distinct from last_event.source);
 else
  if src is distinct from last_event.source then raise exception '拆分或验收条件已变更';end if;
  if act='continue' then
   if status is distinct from 'confirmed' or me is distinct from eng then raise exception '仅指定研发可以继续';end if;
   status:='continued';
  else
   if act not in ('confirm','draft','return') or status is distinct from 'product' or me is distinct from prod then raise exception '仅指定产品可以确认或退回';end if;
   if act='return' and reason='' then raise exception '退回必须有原因';end if;
   questions:=private.question_patch(t,questions,c,me,who);
   status:=case act when 'confirm' then 'confirmed' when 'return' then 'returned' else 'product' end;
  end if;
 end if;
 if not private.valid_actor(t,prod,true) or not private.valid_actor(t,eng,true) then raise exception '请选择已认领且有效的人类成员';end if;
 insert into handoff_events(team_id,requirement_id,source,body) values(t,r.id,src,jsonb_build_object(
  'requirementId',r.id,'actorId',me,'actorName',who,'action',act,'reason',reason,'revision',rev,'createdAt',now(),'local',false,
  'snapshot',src::text,'productActorId',prod,'engineerId',eng,'status',status,'questions',questions,'summary',summary));
 update requirements set product_actor_id=prod,engineer_id=eng where id=r.id;
 insert into requirement_logs(team_id,requirement_id,actor_id,kind,text) values(t,r.id,me,'system',who||' · '||
  case act when 'submit' then '提交产品确认' when 'draft' then '暂存答案' when 'return' then '退回补充' when 'confirm' then '产品确认'
  when 'continue' then '研发继续' else '转交确认' end||' '||reason);
end $$;

create function private.follow_requirement() returns trigger language plpgsql set search_path=pg_catalog,public as $$
declare h handoff_events; me team_actors;
begin
 if new.parent_id is null and (old.version_id is distinct from new.version_id or old.business_line_id is distinct from new.business_line_id) then
  update requirements set version_id=new.version_id,business_line_id=new.business_line_id,direction=new.direction
   where parent_id=new.id and team_id=new.team_id;
 end if;
 if new.state='canceled' and old.state<>'canceled' then
  select * into h from handoff_events where requirement_id=new.id and team_id=new.team_id order by id desc limit 1;
  if h.body->>'status' not in ('continued','canceled') then
   select * into me from team_actors where user_id=auth.uid() and team_id=new.team_id and enabled and kind='human';
   insert into handoff_events(team_id,requirement_id,source,body) values(new.team_id,new.id,h.source,h.body||
    jsonb_build_object('status','canceled','action','cancel','actorId',me.id,'actorName',me.display_name,'createdAt',now()));
  end if;
 end if;
 return new;
end $$;
create trigger follow_requirement after update of version_id,business_line_id,state on public.requirements
 for each row execute function private.follow_requirement();
