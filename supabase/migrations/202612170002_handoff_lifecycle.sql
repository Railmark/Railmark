-- Only new submissions include the title. Old signatures and sources are immutable.
create or replace function private.split_source(t bigint,r bigint) returns jsonb language sql stable set search_path=pg_catalog,public as $$
 select jsonb_build_object('title',p.title,'implementation',p.implementation,'scope',p.scope,'acceptance',p.acceptance,'children',
 coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'implementation',implementation,'scope',scope,'acceptance',acceptance) order by id)
 from requirements where team_id=t and parent_id=r),'[]')) from requirements p where p.id=r and p.team_id=t
$$;

create or replace function private.depart(t bigint,c jsonb,me bigint) returns void language plpgsql set search_path=pg_catalog,public as $$
declare a team_actors; replacement bigint:=nullif((c->>'replacementId')::bigint,0); d date:=(c->>'date')::date;
 h handoff_events; b jsonb; changed bigint[]; actor_name text;
begin
 select * into strict a from team_actors where id=(c->>'actorId')::bigint and team_id=t and kind='human' and enabled for update;
 if a.id=replacement or d is null then raise exception '交接信息无效';end if;
 perform private.check_actor(t,replacement);
 if exists(select 1 from team_members where team_id=t and user_id=a.user_id and role='owner')
 and not exists(select 1 from team_members where team_id=t and user_id<>a.user_id and role='owner') then raise exception '不能停用最后一名所有者';end if;
 if replacement is not null then select display_name into actor_name from team_actors where id=replacement;end if;
 update business_lines set owner_id=replacement where team_id=t and archived_at is null and owner_id=a.id;
 update versions set owner_id=replacement,revision=revision+1 where team_id=t and state='open' and owner_id=a.id;
 update business_line_versions set owner_id=replacement where team_id=t and owner_id=a.id and version_id in (select id from versions where state='open');
 if replacement is not null and (c->>'transferAssignments')::boolean then
  with inserted as (
   insert into version_assignments(team_id,version_id,actor_id,role,start_date,end_date,percent)
   select t,version_id,replacement,role,case when start_date is not null then greatest(start_date,d) end,end_date,percent
    from version_assignments where team_id=t and actor_id=a.id and (end_date is null or end_date>=d)
    and version_id in (select id from versions where state='open') returning id
  ) select array_agg(id) into changed from inserted;
 end if;
 delete from version_assignments where team_id=t and actor_id=a.id and (start_date is null or start_date>=d)
  and version_id in (select id from versions where state='open');
 update version_assignments set end_date=d-1,revision=revision+1 where team_id=t and actor_id=a.id and end_date>=d
  and version_id in (select id from versions where state='open');
 perform private.check_capacity(t,false,changed);
 for h in select distinct on(e.requirement_id) e.* from handoff_events e join requirements r on r.id=e.requirement_id
  where e.team_id=t and r.state<>'canceled' and not exists(select 1 from versions where id=r.version_id and state='released')
  order by e.requirement_id,e.id desc loop
  b:=h.body;
  if b->>'status' in ('continued','canceled') or a.id not in ((b->>'engineerId')::bigint,(b->>'productActorId')::bigint) then continue;end if;
  if replacement is not null and not private.valid_actor(t,replacement,true) then raise exception '接收人尚未认领';end if;
  if (b->>'engineerId')::bigint=a.id then b:=b||jsonb_build_object('engineerId',coalesce(replacement,0));end if;
  if (b->>'productActorId')::bigint=a.id then b:=b||jsonb_build_object('productActorId',coalesce(replacement,0));end if;
  -- Completed work keeps its assignee. Only the outstanding decision roles move.
  update requirements set product_actor_id=nullif((b->>'productActorId')::bigint,0),
    engineer_id=nullif((b->>'engineerId')::bigint,0)
   where team_id=t and id=h.requirement_id and state='done';
  if replacement is null and b->>'status'<>'transfer' then
   b:=b||jsonb_build_object('resumeStatus',b->>'status');
  end if;
  insert into handoff_events(team_id,requirement_id,source,body) values(t,h.requirement_id,h.source,b||
   jsonb_build_object('status',case when replacement is null then 'transfer' else b->>'status' end,'action','transfer','actorId',me,
     'actorName',(select display_name from team_actors where id=me),'createdAt',now(),'reason',a.display_name||' 离队'));
 end loop;
 with moved as (
 update requirements set assignee_actor_id=case when assignee_actor_id=a.id then replacement else assignee_actor_id end,
  assignee=case when assignee_actor_id=a.id then coalesce(actor_name,'') else assignee end,
  product_actor_id=case when product_actor_id=a.id then replacement else product_actor_id end,
  engineer_id=case when engineer_id=a.id then replacement else engineer_id end
 where team_id=t and state not in ('done','canceled') and a.id in (assignee_actor_id,engineer_id,product_actor_id)
 and not exists(select 1 from versions v where v.id=requirements.version_id and v.state='released') returning id)
 insert into requirement_logs(team_id,requirement_id,actor_id,kind,text) select t,id,me,'system',a.display_name||' 离队，转交给 '||coalesce(actor_name,'待处理') from moved;
 delete from team_squad_actors where actor_id=a.id and team_id=t;
 delete from team_invites where team_id=t and target_actor_id=a.id and used_at is null;
 update team_actors set enabled=false where id=a.id;
 delete from team_members where team_id=t and user_id=a.user_id;
end $$;

create or replace function private.handoff(t bigint,c jsonb,me bigint) returns void language plpgsql set search_path=pg_catalog,public as $$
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
  if status='transfer' then
   status:=case when prev->>'resumeStatus' in ('confirmed','product','returned') then prev->>'resumeStatus' else 'returned' end;
  end if;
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
  if src is distinct from last_event.source then raise exception '标题、拆分、交付范围或验收条件已变更';end if;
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

-- The departure command is the durable choice. Do not write to a released version.
-- If that one chosen successor has since left, require manual reassignment.
create function private.reopen_recipient(t bigint, original bigint) returns bigint
language plpgsql stable set search_path=pg_catalog,public as $$
declare candidate bigint;
begin
 if coalesce(original,0)=0 then return 0; end if;
 if private.valid_actor(t,original,true) then return original; end if;
 select (command->>'replacementId')::bigint into candidate from planning_ops
 where team_id=t and command->>'kind'='depart' and command->>'actorId'=original::text
 order by created_at desc, operation_id desc limit 1;
 if private.valid_actor(t,candidate,true) then return candidate; end if;
 return 0;
end $$;

create function private.reopen_handoffs() returns trigger
language plpgsql set search_path=pg_catalog,public as $$
declare h handoff_events; b jsonb; prod bigint; eng bigint; me team_actors; stage text;
begin
 select * into strict me from team_actors where team_id=new.team_id and user_id=auth.uid() and enabled and kind='human';
 for h in select distinct on (e.requirement_id) e.* from handoff_events e
   join requirements r on r.id=e.requirement_id and r.team_id=e.team_id
   where e.team_id=new.team_id and r.version_id=new.id and r.state<>'canceled'
   order by e.requirement_id,e.id desc loop
  b:=h.body;
  stage:=b->>'status';
  if stage not in ('product','returned','confirmed','transfer') then continue; end if;
  prod:=private.reopen_recipient(new.team_id,(b->>'productActorId')::bigint);
  eng:=private.reopen_recipient(new.team_id,(b->>'engineerId')::bigint);
  if prod=(b->>'productActorId')::bigint and eng=(b->>'engineerId')::bigint then continue; end if;
  if stage<>'transfer' and (prod=0 or eng=0) then
   b:=b||jsonb_build_object('resumeStatus',stage);
   stage:='transfer';
  end if;
  update requirements set product_actor_id=nullif(prod,0), engineer_id=nullif(eng,0)
   where team_id=new.team_id and id=h.requirement_id;
  insert into handoff_events(team_id,requirement_id,source,body) values(new.team_id,h.requirement_id,h.source,
    b||jsonb_build_object('productActorId',prod,'engineerId',eng,'status',stage,'action','transfer',
      'actorId',me.id,'actorName',me.display_name,'createdAt',now(),'reason','版本重开，原交接成员已失效'));
 end loop;
 return new;
end $$;
revoke all on function private.reopen_recipient(bigint,bigint), private.reopen_handoffs() from public,anon,authenticated;
create trigger reopen_handoffs after update of state on public.versions for each row
 when (old.state='released' and new.state='open') execute function private.reopen_handoffs();
