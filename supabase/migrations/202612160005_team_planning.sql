create function private.depart(t bigint,c jsonb,me bigint) returns void language plpgsql set search_path=pg_catalog,public as $$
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
  where e.team_id=t and r.state not in ('done','canceled') and not exists(select 1 from versions where id=r.version_id and state='released')
  order by e.requirement_id,e.id desc loop
  b:=h.body;
  if b->>'status' in ('continued','canceled') or a.id not in ((b->>'engineerId')::bigint,(b->>'productActorId')::bigint) then continue;end if;
  if replacement is not null and not private.valid_actor(t,replacement,true) then raise exception '接收人尚未认领';end if;
  if (b->>'engineerId')::bigint=a.id then b:=b||jsonb_build_object('engineerId',coalesce(replacement,0));end if;
  if (b->>'productActorId')::bigint=a.id then b:=b||jsonb_build_object('productActorId',coalesce(replacement,0));end if;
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

create function private.version_command(t bigint,c jsonb) returns bigint language plpgsql set search_path=pg_catalog,public as $$
declare j jsonb:=c->'version';v versions; vid bigint:=(j->>'id')::bigint; startday date:=nullif(j->>'startDate','')::date;
 lastday date:=nullif(j->>'releaseDate','')::date; oid bigint:=nullif((j->>'ownerId')::bigint,0);
begin
 if startday>lastday then raise exception '发布日期不能早于开始日';end if;
 perform private.check_actor(t,oid);
 if vid=0 then
  insert into versions(team_id,name,state,start_date,release_date,description,health,owner_id,sort_order)
  values(t,trim(j->>'name'),j->>'state',j->>'startDate',j->>'releaseDate',j->>'description',j->>'health',oid,
   (select coalesce(max(sort_order),0)+1 from versions where team_id=t)) returning id into vid;
  return vid;
 end if;
 select * into strict v from versions where team_id=t and id=vid;
 if v.revision is distinct from (j->>'revision')::bigint then raise exception '版本修订冲突';end if;
 if v.state='released' and j->>'state'<>'open' then raise exception '请先重开版本';end if;
 if c->>'kind'='deleteVersion' then
  if v.name<>j->>'name' or exists(select 1 from requirements where version_id=vid) then raise exception '非空版本不能删除';end if;
  delete from versions where id=vid;
  return vid;
 end if;
 if v.start_date<>j->>'startDate' or v.release_date<>j->>'releaseDate' then
  if exists(select 1 from version_assignments where version_id=vid and (start_date<startday or end_date>lastday))
  or exists(select 1 from requirements where version_id=vid and (planned_date<startday or planned_date>lastday)) then
   if c->>'adjust' is distinct from 'true' then raise exception '存在越界安排或需求';end if;
   update version_assignments set start_date=greatest(start_date,startday),end_date=least(end_date,lastday),revision=revision+1
    where version_id=vid and (start_date<startday or end_date>lastday);
   update requirements set planned_date=least(greatest(planned_date,startday),lastday)
    where version_id=vid and (planned_date<startday or planned_date>lastday);
  end if;
 end if;
 update versions set name=trim(j->>'name'),owner_id=oid,state=j->>'state',start_date=j->>'startDate',release_date=j->>'releaseDate',
  description=j->>'description',health=j->>'health',revision=revision+1 where id=vid;
 return vid;
end $$;

create function public.workspace_command(p_team_id bigint,p_expected bigint,p_key text,p_cmd jsonb)
returns bigint language plpgsql security definer set search_path=pg_catalog,public as $$
declare t bigint:=p_team_id; c jsonb:=p_cmd;k text:=c->>'kind';me bigint; current_rev bigint; saved planning_ops;
 result_id bigint:=0; j jsonb; oid bigint; vid bigint; lid bigint; seq int:=0;
begin
 if auth.uid() is null or not private.is_team_member(t) then raise exception '非团队成员';end if;
 select planning_revision into strict current_rev from teams where id=t for update;
 select id into strict me from team_actors where team_id=t and user_id=auth.uid() and kind='human' and enabled;
 if not private.is_team_member(t) then raise exception '已失去团队权限';end if;
 select * into saved from planning_ops where team_id=t and operation_id=p_key;
 if found then
  if saved.user_id<>auth.uid() or saved.command<>c then raise exception '重复操作 ID';end if;
  return saved.result;
 end if;
 if k not in ('issue','child','deleteIssue','state','meta','delivery','handoff','batch') and not private.is_team_admin(t)
 then raise exception '仅管理员可修改团队规划';end if;
 if (p_expected is null and k in ('order','handoff','batch','line','goal','assign','profile','depart'))
 or (p_expected is not null and current_rev<>p_expected) then raise exception '修订冲突，当前为 %，请刷新核对',current_rev;end if;
 if k in ('issue','child','deleteIssue','state','meta','delivery') then result_id:=private.issue_command(t,c,me);
 elsif k='batch' then perform private.batch_command(t,c,me);
 elsif k='handoff' then perform private.handoff(t,c,me);
 elsif k='assign' then perform private.assign_command(t,c);
 elsif k in ('version','deleteVersion') then result_id:=private.version_command(t,c);
 elsif k='line' then
  j:=c->'line';oid:=nullif((j->>'ownerId')::bigint,0);perform private.check_actor(t,oid);
  j:=j||jsonb_build_object('name',regexp_replace(trim(normalize(j->>'name',NFKC)),'[[:space:]]+',' ','g'));
  if (j->>'id')::bigint=0 then
   insert into business_lines(team_id,name,description,tone,owner_id) values(t,j->>'name',j->>'description',j->>'tone',oid) returning id into result_id;
  else
   update business_lines set name=j->>'name',description=j->>'description',tone=j->>'tone',owner_id=oid,archived_at=nullif(j->>'archivedAt','')::timestamptz
    where team_id=t and id=(j->>'id')::bigint returning id into strict result_id;
  end if;
 elsif k='goal' then
  j:=c->'goal';oid:=nullif((j->>'ownerId')::bigint,0);vid:=(j->>'versionId')::bigint;lid:=(j->>'businessLineId')::bigint;
  perform private.check_open(t,vid);perform private.check_actor(t,oid);
  if c->>'remove'='true' then
   if exists(select 1 from requirements where team_id=t and business_line_id=lid and version_id=vid) then raise exception '请先移走需求';end if;
   delete from business_line_versions where team_id=t and version_id=vid and business_line_id=lid;
  else
   if not exists(select 1 from business_lines where team_id=t and id=lid and archived_at is null) then raise exception '业务线不可用';end if;
   insert into business_line_versions(team_id,business_line_id,version_id,owner_id,goal) values(t,lid,vid,oid,j->>'goal')
    on conflict(team_id,business_line_id,version_id) do update set goal=excluded.goal,owner_id=excluded.owner_id;
  end if;
 elsif k='depart' then perform private.depart(t,c,me);
 elsif k='profile' then
  update team_actors set display_name=trim(c->>'displayName'),jobs=array(select jsonb_array_elements_text(c->'jobs'))
   where team_id=t and id=(c->>'actorId')::bigint and enabled and kind='human' returning id into strict result_id;
 elsif k='placeholder' then
  insert into team_actors(team_id,kind,display_name,email) values(t,'human',c->>'displayName',c->>'email') returning id into result_id;
  insert into team_squad_actors(team_id,actor_id,squad_id) select distinct t,result_id,value::bigint from jsonb_array_elements_text(c->'targetSquadIds');
 elsif k='squad' then
  if exists(select 1 from jsonb_array_elements_text(c->'actorIds') where not private.valid_actor(t,value::bigint,false,false))
   then raise exception '成员不可用';end if;
  oid:=nullif((c->>'defaultWorkflowId')::bigint,0);
  if oid is not null and not exists(select 1 from team_workflows where team_id=t and id=oid) then raise exception '编排流不属于本团队';end if;
  if coalesce((c->>'id')::bigint,0)=0 then
   insert into team_squads(team_id,name,issue_prefix,description,default_workflow_id)
    values(t,c->>'name',c->>'issuePrefix',c->>'description',oid) returning id into result_id;
  else
   update team_squads set name=c->>'name',issue_prefix=c->>'issuePrefix',description=c->>'description',default_workflow_id=oid
    where id=(c->>'id')::bigint and team_id=t returning id into strict result_id;
   delete from team_squad_actors where team_id=t and squad_id=result_id;
  end if;
  insert into team_squad_actors(team_id,squad_id,actor_id) select distinct t,result_id,value::bigint from jsonb_array_elements_text(c->'actorIds');
 elsif k='squadMember' then
  if c->>'add'='true' then
   if not private.valid_actor(t,(c->>'actorId')::bigint,false,false) then raise exception '成员不可用';end if;
   insert into team_squad_actors(team_id,squad_id,actor_id) values(t,(c->>'squadId')::bigint,(c->>'actorId')::bigint);
  else
   delete from team_squad_actors where team_id=t and squad_id=(c->>'squadId')::bigint and actor_id=(c->>'actorId')::bigint;
  end if;
 elsif k='deleteSquad' then
  delete from team_squads where team_id=t and id=(c->>'squadId')::bigint;
 elsif k='role' then
  if c->>'role' not in ('admin','member') then raise exception '非法角色';end if;
  update team_members set role=c->>'role' where team_id=t and user_id=(c->>'userId')::uuid and role<>'owner' returning id into strict result_id;
 elsif k='order' then
  if jsonb_array_length(c->'placements')<>(select count(*) from versions where team_id=t) or
   jsonb_array_length(c->'placements')<>(select count(distinct value->>'id') from jsonb_array_elements(c->'placements'))
  then raise exception '版本列表已变化';end if;
  for j in select value from jsonb_array_elements(c->'placements') loop
   seq:=seq+1;
   update versions set state=j->>'state',sort_order=seq,revision=revision+1 where team_id=t and id=(j->>'id')::bigint;
   if not found then raise exception '版本列表已变化';end if;
  end loop;
 elsif k in ('health','pin') then
  update versions set health=coalesce(c->>'health',health),pinned=coalesce((c->>'pinned')::boolean,pinned),revision=revision+1
   where team_id=t and id=(c->>'id')::bigint and state='open' returning id into strict result_id;
 else raise exception '未知操作';end if;
 insert into planning_ops(team_id,operation_id,user_id,command,result) values(t,p_key,auth.uid(),c,result_id);
 update teams set planning_revision=planning_revision+1 where id=t;
 return result_id;
end $$;
revoke all on function public.workspace_command(bigint,bigint,text,jsonb) from public,anon;
grant execute on function public.workspace_command(bigint,bigint,text,jsonb) to authenticated;
