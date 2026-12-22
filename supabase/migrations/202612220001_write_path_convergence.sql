-- Phase 1-C: Converge entity-level optimistic locking, freeze guards, and atomic project ordering.
create or replace function private.issue_command(t bigint, c jsonb, me bigint) returns bigint
language plpgsql set search_path=pg_catalog,public as $$
declare
 k text:=c->>'kind'; i jsonb:=c->'input'; rid bigint:=nullif((i->>'id')::bigint,0);
 r requirements; parent requirements; line_id bigint; link jsonb; h jsonb; label text;
begin
 if rid is not null then
  select * into strict r from requirements where id=rid and team_id=t for update;
  if not i?'revision' then
   raise exception '请重新读取需求，当前修订为 %', r.revision;
  end if;
  if nullif(i->>'revision','')::bigint is distinct from r.revision then
   raise exception '需求修订冲突，当前为 %，请刷新核对', r.revision;
  end if;
  perform private.check_open(t, r.version_id);
  select body into h from handoff_events where team_id=t and requirement_id=rid order by id desc limit 1;
 elsif k not in ('issue','child') then
  raise exception '需求不存在';
 end if;

 if k='deleteIssue' then
  if exists(select 1 from requirements where team_id=t and parent_id=rid) then
   raise exception '请先处理子任务';
  end if;
  if exists(select 1 from handoff_events where team_id=t and requirement_id=rid) then
   raise exception '有交接历史，请改为取消需求';
  end if;
  if exists(select 1 from requirement_comments where team_id=t and requirement_id=rid) then
   raise exception '有评论记录，请改为取消需求';
  end if;
  if (i->>'logs')::int is distinct from (select count(*) from requirement_logs where team_id=t and requirement_id=rid)
   or (i->>'deliveries')::int is distinct from (select count(*) from deliveries where team_id=t and requirement_id=rid)
  then raise exception '日志或交付记录数量已变化，请核对后重新确认'; end if;
  delete from requirements where team_id=t and id=rid;
  return rid;
 elsif k='delivery' then
  update deliveries set branch=coalesce(i->>'branch',branch), state=coalesce(i->>'state',state)
   where team_id=t and requirement_id=rid and project_id=(i->>'projectId')::bigint and group_name=i->>'group';
  if not found then raise exception '关联已变化'; end if;
  update requirements set revision=revision+1 where id=rid;
 elsif k='state' then
  update requirements set state=i->>'state', sort_order=coalesce((i->>'sortOrder')::bigint,sort_order) where id=rid;
 elsif k='meta' then
  update requirements set priority=i->>'priority', labels=i->'labels', squad_id=nullif((i->>'squadId')::bigint,0),
   workflow_id=case when i?'workflowId' then nullif((i->>'workflowId')::bigint,0) else workflow_id end,
   assignee=i->>'assignee', assignee_actor_id=nullif((i->>'assigneeActorId')::bigint,0) where id=rid;
 else
  if rid is not null and r.parent_id is distinct from nullif((i->>'parentId')::bigint,0) then
   raise exception '不能更换父需求';
  end if;
  if coalesce((i->>'parentId')::bigint,0)>0 then
   select * into strict parent from requirements where team_id=t and id=(i->>'parentId')::bigint for update;
   if parent.parent_id is not null then raise exception '不支持二级子任务'; end if;
   if k='child' then
    if parent.state='canceled' then raise exception '需求已取消，不能新建子任务'; end if;
    perform private.check_open(t, parent.version_id);
    if not i?'parentRevision' or nullif(i->>'parentRevision','')::bigint is distinct from parent.revision then
     raise exception '需求修订冲突，当前为 %，请刷新核对', parent.revision;
    end if;
   end if;
   line_id:=parent.business_line_id;
  else
   line_id:=nullif((i->>'businessLineId')::bigint,0);
   label:=regexp_replace(trim(normalize(i->>'direction',NFKC)),'[[:space:]]+',' ','g');
   if line_id is null and label<>'' then
    select id into line_id from business_lines where team_id=t and lower(name)=lower(label);
    if not found then
     if not private.is_team_admin(t) then raise exception '请管理员新建业务线'; end if;
     insert into business_lines(team_id,name) values(t,label) returning id into line_id;
    end if;
   end if;
  end if;
  if rid is null then
   insert into requirements(team_id,version_id,issue_key,parent_id,title,category,direction,business_line_id,state,priority,
    assignee,assignee_actor_id,labels,squad_id,workflow_id,background,implementation,scope,acceptance,source_url,planned_date,product_actor_id,engineer_id)
   values(t,case when parent.id is not null then parent.version_id else nullif((i->>'versionId')::bigint,0) end,
    allocate_issue_key(t),parent.id,trim(i->>'title'),coalesce(i->>'category',parent.category,''),coalesce(i->>'direction',''),line_id,
    coalesce(i->>'state','todo'),coalesce(i->>'priority','none'),coalesce(i->>'assignee',''),nullif((i->>'assigneeActorId')::bigint,0),
    coalesce(i->'labels','[]'),nullif((i->>'squadId')::bigint,0),coalesce(nullif((i->>'workflowId')::bigint,0),parent.workflow_id),
    coalesce(i->>'background',''),coalesce(i->>'implementation',''),coalesce(i->>'scope',''),coalesce(i->>'acceptance',''),
    coalesce(i->>'sourceUrl',''),nullif(i->>'plannedDate','')::date,nullif((i->>'productActorId')::bigint,0),nullif((i->>'engineerId')::bigint,0))
   returning id into rid;
   if k='child' then update requirements set revision=revision+1 where id=parent.id; end if;
  else
   if h->>'status' not in ('continued','canceled') and
    (r.product_actor_id is distinct from nullif((i->>'productActorId')::bigint,0) or r.engineer_id is distinct from nullif((i->>'engineerId')::bigint,0))
    then raise exception '请从待确认事项转交'; end if;
   update requirements set title=trim(i->>'title'),category=i->>'category',direction=i->>'direction',business_line_id=line_id,
    version_id=nullif((i->>'versionId')::bigint,0),state=i->>'state',priority=i->>'priority',assignee=i->>'assignee',
    assignee_actor_id=nullif((i->>'assigneeActorId')::bigint,0),labels=i->'labels',squad_id=nullif((i->>'squadId')::bigint,0),
    workflow_id=nullif((i->>'workflowId')::bigint,0),background=i->>'background',implementation=i->>'implementation',scope=i->>'scope',
    acceptance=i->>'acceptance',source_url=i->>'sourceUrl',planned_date=nullif(i->>'plannedDate','')::date,
    product_actor_id=nullif((i->>'productActorId')::bigint,0),engineer_id=nullif((i->>'engineerId')::bigint,0)
   where id=rid;
  end if;
  if i?'projects' then
   delete from deliveries d where d.team_id=t and d.requirement_id=rid and not exists(select 1 from jsonb_array_elements(i->'projects') x
    where (x->>'projectId')::bigint=d.project_id and x->>'group'=d.group_name);
   for link in select value from jsonb_array_elements(i->'projects') loop
    insert into deliveries(team_id,requirement_id,project_id,group_name,state,branch,base_branch,push_target)
     values(t,rid,(link->>'projectId')::bigint,link->>'group',link->>'state',link->>'branch',link->>'baseBranch',link->>'pushTarget')
     on conflict(requirement_id,project_id,group_name) do update set state=excluded.state,branch=excluded.branch,
     base_branch=excluded.base_branch,push_target=excluded.push_target
     where (deliveries.state,deliveries.branch,deliveries.base_branch,deliveries.push_target)
       is distinct from (excluded.state,excluded.branch,excluded.base_branch,excluded.push_target);
   end loop;
  end if;
 end if;
 insert into requirement_logs(team_id,requirement_id,actor_id,kind,text)
 values(t,rid,me,'system',case when r.id is null then '创建需求' else '更新需求 · '||r.issue_key end);
 return rid;
end $$;

create or replace function private.version_command_base(t bigint, c jsonb) returns bigint
language plpgsql set search_path=pg_catalog,public as $$
declare j jsonb:=c->'version'; v versions; vid bigint:=(j->>'id')::bigint; startday date:=nullif(j->>'startDate','')::date;
 lastday date:=nullif(j->>'releaseDate','')::date; oid bigint:=nullif((j->>'ownerId')::bigint,0);
begin
 if startday>lastday then raise exception '发布日期不能早于开始日'; end if;
 perform private.check_actor(t, oid);
 if vid=0 then
  insert into versions(team_id,name,state,start_date,release_date,description,health,owner_id,sort_order)
  values(t,trim(j->>'name'),j->>'state',j->>'startDate',j->>'releaseDate',j->>'description',j->>'health',oid,
   (select coalesce(max(sort_order),0)+1 from versions where team_id=t)) returning id into vid;
  return vid;
 end if;
 select * into strict v from versions where team_id=t and id=vid for update;
 if v.revision is distinct from (j->>'revision')::bigint then raise exception '版本修订冲突，当前为 %，请刷新核对', v.revision; end if;
 if v.state='released' and j->>'state'<>'open' then raise exception '请先重开版本'; end if;
 if c->>'kind'='deleteVersion' then
  if v.name<>j->>'name' or exists(select 1 from requirements where version_id=vid)
   or exists(select 1 from version_assignments where version_id=vid)
   or exists(select 1 from business_line_versions where version_id=vid)
  then raise exception '非空版本不能删除，请先移走需求、目标与人员'; end if;
  delete from versions where id=vid;
  return vid;
 end if;
 if v.start_date<>j->>'startDate' or v.release_date<>j->>'releaseDate' then
  if exists(select 1 from version_assignments where version_id=vid and (start_date<startday or end_date>lastday))
  or exists(select 1 from requirements where version_id=vid and (planned_date<startday or planned_date>lastday)) then
   if c->>'adjust' is distinct from 'true' then raise exception '存在越界安排或需求'; end if;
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

create or replace function public.workspace_command(p_team_id bigint, p_expected bigint, p_key text, p_cmd jsonb)
returns bigint language plpgsql security definer set search_path=pg_catalog,public as $$
declare t bigint:=p_team_id; c jsonb:=p_cmd; k text:=c->>'kind'; me bigint; current_rev bigint; saved planning_ops;
 result_id bigint:=0; j jsonb; oid bigint; vid bigint; lid bigint; seq int:=0; v versions;
begin
 if auth.uid() is null or not private.is_team_member(t) then raise exception '非团队成员'; end if;
 select planning_revision into strict current_rev from teams where id=t for update;
 select id into strict me from team_actors where team_id=t and user_id=auth.uid() and kind='human' and enabled;
 if not private.is_team_member(t) then raise exception '已失去团队权限'; end if;
 select * into saved from planning_ops where team_id=t and operation_id=p_key;
 if found then
  if saved.user_id<>auth.uid() or saved.command<>c then raise exception '重复操作 ID'; end if;
  return saved.result;
 end if;
 if k not in ('issue','child','deleteIssue','state','meta','delivery','handoff','batch','reorderProjects')
  and not private.is_team_admin(t)
 then raise exception '仅管理员可修改团队规划'; end if;
 if (p_expected is null and k in ('order','handoff','batch','line','goal','assign','profile','depart'))
  or (p_expected is not null and current_rev<>p_expected)
 then raise exception '修订冲突，当前为 %，请刷新核对', current_rev; end if;

 if k in ('issue','child','deleteIssue','state','meta','delivery') then result_id:=private.issue_command(t,c,me);
 elsif k='batch' then perform private.batch_command(t,c,me);
 elsif k='handoff' then perform private.handoff(t,c,me);
 elsif k='assign' then perform private.assign_command(t,c);
 elsif k in ('version','deleteVersion') then result_id:=private.version_command(t,c);
 elsif k='line' then
  j:=c->'line'; oid:=nullif((j->>'ownerId')::bigint,0); perform private.check_actor(t,oid);
  j:=j||jsonb_build_object('name',regexp_replace(trim(normalize(j->>'name',NFKC)),'[[:space:]]+',' ','g'));
  if (j->>'id')::bigint=0 then
   insert into business_lines(team_id,name,description,tone,owner_id) values(t,j->>'name',j->>'description',j->>'tone',oid) returning id into result_id;
  else
   update business_lines set name=j->>'name',description=j->>'description',tone=j->>'tone',owner_id=oid,archived_at=nullif(j->>'archivedAt','')::timestamptz
    where team_id=t and id=(j->>'id')::bigint returning id into strict result_id;
  end if;
 elsif k='goal' then
  j:=c->'goal'; oid:=nullif((j->>'ownerId')::bigint,0); vid:=(j->>'versionId')::bigint; lid:=(j->>'businessLineId')::bigint;
  perform private.check_open(t,vid); perform private.check_actor(t,oid);
  if c->>'remove'='true' then
   if exists(select 1 from requirements where team_id=t and business_line_id=lid and version_id=vid) then raise exception '请先移走需求'; end if;
   delete from business_line_versions where team_id=t and version_id=vid and business_line_id=lid;
  else
   if not exists(select 1 from business_lines where team_id=t and id=lid and archived_at is null) then raise exception '业务线不可用'; end if;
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
   then raise exception '成员不可用'; end if;
  oid:=nullif((c->>'defaultWorkflowId')::bigint,0);
  if oid is not null and not exists(select 1 from team_workflows where team_id=t and id=oid) then raise exception '编排流不属于本团队'; end if;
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
   if not private.valid_actor(t,(c->>'actorId')::bigint,false,false) then raise exception '成员不可用'; end if;
   insert into team_squad_actors(team_id,squad_id,actor_id) values(t,(c->>'squadId')::bigint,(c->>'actorId')::bigint);
  else
   delete from team_squad_actors where team_id=t and squad_id=(c->>'squadId')::bigint and actor_id=(c->>'actorId')::bigint;
  end if;
 elsif k='deleteSquad' then
  delete from team_squads where team_id=t and id=(c->>'squadId')::bigint;
 elsif k='role' then
  if c->>'role' not in ('admin','member') then raise exception '非法角色'; end if;
  update team_members set role=c->>'role' where team_id=t and user_id=(c->>'userId')::uuid and role<>'owner' returning id into strict result_id;
 elsif k='order' then
  if jsonb_array_length(c->'placements')<>(select count(*) from versions where team_id=t) or
   jsonb_array_length(c->'placements')<>(select count(distinct value->>'id') from jsonb_array_elements(c->'placements'))
  then raise exception '版本列表已变化'; end if;
  for j in select value from jsonb_array_elements(c->'placements') loop
   seq:=seq+1;
   update versions set state=j->>'state',sort_order=seq,revision=revision+1 where team_id=t and id=(j->>'id')::bigint;
   if not found then raise exception '版本列表已变化'; end if;
  end loop;
 elsif k in ('health','pin') then
  select * into strict v from versions where team_id=t and id=(c->>'id')::bigint for update;
  if v.state<>'open' then raise exception '已发布版本请先重新打开'; end if;
  if not c?'revision' or nullif(c->>'revision','')::bigint is distinct from v.revision then
   raise exception '版本修订冲突，当前为 %，请刷新核对', v.revision;
  end if;
  update versions set health=coalesce(c->>'health',health),pinned=coalesce((c->>'pinned')::boolean,pinned),revision=revision+1
   where id=v.id returning id into strict result_id;
 elsif k='reorderProjects' then
  if jsonb_array_length(c->'ids')<>(select count(*) from projects where team_id=t) or
   jsonb_array_length(c->'ids')<>(select count(distinct value::bigint) from jsonb_array_elements_text(c->'ids'))
  then raise exception '项目列表已变化'; end if;
  for oid in select value::bigint from jsonb_array_elements_text(c->'ids') loop
   seq:=seq+1;
   update projects set sort_order=seq where team_id=t and id=oid;
   if not found then raise exception '项目列表已变化'; end if;
  end loop;
 elsif k='removeProject' then
  oid:=(c->>'id')::bigint;
  if not exists(select 1 from projects where team_id=t and id=oid) then raise exception '项目已不存在'; end if;
  if exists(select 1 from deliveries where team_id=t and project_id=oid) then raise exception '仍有需求在用，不能移除'; end if;
  delete from projects where team_id=t and id=oid returning id into strict result_id;
 else raise exception '未知操作'; end if;

 insert into planning_ops(team_id,operation_id,user_id,command,result) values(t,p_key,auth.uid(),c,result_id);
 update teams set planning_revision=planning_revision+1 where id=t;
 return result_id;
end $$;
revoke all on function private.issue_command(bigint,jsonb,bigint), private.version_command_base(bigint,jsonb), public.workspace_command(bigint,bigint,text,jsonb) from public,anon;
grant execute on function public.workspace_command(bigint,bigint,text,jsonb) to authenticated;
revoke delete on public.projects from authenticated,anon;
