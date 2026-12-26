alter table public.requirements add column if not exists body_document text not null default '';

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
    assignee,assignee_actor_id,labels,squad_id,workflow_id,background,implementation,scope,acceptance,body_document,source_url,planned_date,planned_start_time,planned_end_time,product_actor_id,engineer_id)
   values(t,case when parent.id is not null then parent.version_id else nullif((i->>'versionId')::bigint,0) end,
    allocate_issue_key(t),parent.id,trim(i->>'title'),coalesce(i->>'category',parent.category,''),coalesce(i->>'direction',''),line_id,
    coalesce(i->>'state','todo'),coalesce(i->>'priority','none'),coalesce(i->>'assignee',''),nullif((i->>'assigneeActorId')::bigint,0),
    coalesce(i->'labels','[]'),nullif((i->>'squadId')::bigint,0),coalesce(nullif((i->>'workflowId')::bigint,0),parent.workflow_id),
    coalesce(i->>'background',''),coalesce(i->>'implementation',''),coalesce(i->>'scope',''),coalesce(i->>'acceptance',''),coalesce(i->>'bodyDocument',''),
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
    acceptance=i->>'acceptance',body_document=coalesce(nullif(i->>'bodyDocument',''),r.body_document),source_url=i->>'sourceUrl',planned_date=pdate,planned_start_time=pstart,planned_end_time=pend,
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
