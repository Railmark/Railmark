-- Persist optional daily time-slot schedule (HH:MM) on requirements for Day/Week calendar views.
alter table public.requirements
  add column if not exists planned_start_time text,
  add column if not exists planned_end_time text;

create or replace function private.batch_command(t bigint, c jsonb, me bigint) returns void
language plpgsql set search_path=pg_catalog,public as $$
declare
 ids bigint[]:=array(select distinct value::bigint from jsonb_array_elements_text(c->'ids'));
 moving boolean:=c?'versionId' or c?'businessLineId';r requirements;v versions; d date; a team_actors;
 st text; et text;
begin
 if cardinality(ids)=0 or (select count(*) from requirements where team_id=t and id=any(ids))<>cardinality(ids)
 then raise exception '所选需求不存在';end if;
 if moving and exists(select 1 from requirements where team_id=t and id=any(ids) and parent_id is not null and not parent_id=any(ids))
 then raise exception '请移动父需求';end if;
 if (c->>'assigneeActorId')::bigint>0 then
  select * into strict a from team_actors where team_id=t and id=(c->>'assigneeActorId')::bigint and enabled and kind='human';
 end if;
 if c?'versionId' then
  perform private.check_open(t,(c->>'versionId')::bigint);
  select * into v from versions where team_id=t and id=(c->>'versionId')::bigint;
 end if;
 for r in select * from requirements where team_id=t and (id=any(ids) or (moving and parent_id=any(ids))) order by parent_id nulls first,id loop
  d:=r.planned_date;
  st:=r.planned_start_time;
  et:=r.planned_end_time;
  if d<nullif(v.start_date,'')::date or d>nullif(v.release_date,'')::date then
   case c->>'dates'
    when 'keep' then null;
    when 'clear' then d:=null; st:=null; et:=null;
    when 'clamp' then d:=least(greatest(d,nullif(v.start_date,'')::date),nullif(v.release_date,'')::date);
    else raise exception '计划日越界，请选择处理方式';end case;
  end if;
  if r.id=any(ids) and c?'plannedDate' then
   d:=nullif(c->>'plannedDate','')::date;
   if d is null then st:=null; et:=null; end if;
  end if;
  if r.id=any(ids) and c?'plannedStartTime' then
   st:=nullif(c->>'plannedStartTime','');
   if st is null then et:=null; end if;
  end if;
  if r.id=any(ids) and c?'plannedEndTime' then
   et:=nullif(c->>'plannedEndTime','');
  end if;
  update requirements set version_id=case when c?'versionId' then v.id else version_id end,
   business_line_id=case when c?'businessLineId' then nullif((c->>'businessLineId')::bigint,0) else business_line_id end,
   direction=case when c?'businessLineId' then '' else direction end,
   planned_date=d,
   planned_start_time=st,
   planned_end_time=et,
   assignee_actor_id=case when id=any(ids) and c?'assigneeActorId' then a.id else assignee_actor_id end,
   assignee=case when id=any(ids) and c?'assigneeActorId' then coalesce(a.display_name,'') else assignee end,
   squad_id=case when id=any(ids) and c?'squadId' then nullif((c->>'squadId')::bigint,0) else squad_id end
   where id=r.id;
  insert into requirement_logs(team_id,requirement_id,actor_id,kind,text) values(t,r.id,me,'system','调整范围、负责人或计划日');
 end loop;
end $$;

create or replace function private.issue_command(t bigint, c jsonb, me bigint) returns bigint
language plpgsql set search_path=pg_catalog,public as $$
declare
 k text:=c->>'kind'; i jsonb:=c->'input'; rid bigint:=nullif((i->>'id')::bigint,0);
 r requirements; parent requirements; line_id bigint; link jsonb; h jsonb; label text;
 pdate date; pstart text; pend text;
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
  pdate:=nullif(i->>'plannedDate','')::date;
  pstart:=case when pdate is null then null else nullif(i->>'plannedStartTime','') end;
  pend:=case when pstart is null then null else nullif(i->>'plannedEndTime','') end;
  if rid is null then
   insert into requirements(team_id,version_id,issue_key,parent_id,title,category,direction,business_line_id,state,priority,
    assignee,assignee_actor_id,labels,squad_id,workflow_id,background,implementation,scope,acceptance,source_url,planned_date,planned_start_time,planned_end_time,product_actor_id,engineer_id)
   values(t,case when parent.id is not null then parent.version_id else nullif((i->>'versionId')::bigint,0) end,
    allocate_issue_key(t),parent.id,trim(i->>'title'),coalesce(i->>'category',parent.category,''),coalesce(i->>'direction',''),line_id,
    coalesce(i->>'state','todo'),coalesce(i->>'priority','none'),coalesce(i->>'assignee',''),nullif((i->>'assigneeActorId')::bigint,0),
    coalesce(i->'labels','[]'),nullif((i->>'squadId')::bigint,0),coalesce(nullif((i->>'workflowId')::bigint,0),parent.workflow_id),
    coalesce(i->>'background',''),coalesce(i->>'implementation',''),coalesce(i->>'scope',''),coalesce(i->>'acceptance',''),
    coalesce(i->>'sourceUrl',''),pdate,pstart,pend,nullif((i->>'productActorId')::bigint,0),nullif((i->>'engineerId')::bigint,0))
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
    acceptance=i->>'acceptance',source_url=i->>'sourceUrl',planned_date=pdate,planned_start_time=pstart,planned_end_time=pend,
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
