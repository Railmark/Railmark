create function private.issue_command(t bigint,c jsonb,me bigint) returns bigint language plpgsql set search_path=pg_catalog,public as $$
declare
 k text:=c->>'kind'; i jsonb:=c->'input'; rid bigint:=nullif((i->>'id')::bigint,0);
 r requirements; parent requirements; line_id bigint; link jsonb; h jsonb; label text; child boolean:=k='child';
begin
 if rid is not null then
  select * into strict r from requirements where id=rid and team_id=t for update;
  if i?'revision' and r.revision is distinct from (i->>'revision')::bigint then raise exception '需求修订冲突，当前为 %',r.revision;end if;
  perform private.check_open(t,r.version_id);
  select body into h from handoff_events where team_id=t and requirement_id=rid order by id desc limit 1;
 elsif k not in ('issue','child') then raise exception '需求不存在';end if;
 if k='deleteIssue' then
  if not i?'revision' or exists(select 1 from requirements where team_id=t and parent_id=rid)
   or (i->>'logs')::int is distinct from (select count(*) from requirement_logs where team_id=t and requirement_id=rid)
   or (i->>'deliveries')::int is distinct from (select count(*) from deliveries where team_id=t and requirement_id=rid)
  then raise exception '请先处理子任务或核对最新日志和交付';end if;
  delete from requirements where team_id=t and id=rid;
  return rid;
 elsif k='delivery' then
  update deliveries set branch=coalesce(i->>'branch',branch),state=coalesce(i->>'state',state)
   where team_id=t and requirement_id=rid and project_id=(i->>'projectId')::bigint and group_name=i->>'group';
  if not found then raise exception '关联已变化';end if;
  update requirements set revision=revision+1 where id=rid;
 elsif k='state' then
  update requirements set state=i->>'state',sort_order=coalesce((i->>'sortOrder')::bigint,sort_order) where id=rid;
 elsif k='meta' then
  update requirements set priority=i->>'priority',labels=i->'labels',squad_id=nullif((i->>'squadId')::bigint,0),
   assignee=i->>'assignee',assignee_actor_id=nullif((i->>'assigneeActorId')::bigint,0) where id=rid;
 else
  if rid is not null and (not i?'revision' or r.parent_id is distinct from nullif((i->>'parentId')::bigint,0)) then raise exception '请重新读取需求';end if;
  if coalesce((i->>'parentId')::bigint,0)>0 then
   select * into strict parent from requirements where team_id=t and id=(i->>'parentId')::bigint;
   if parent.parent_id is not null then raise exception '不支持二级子任务';end if;
   line_id:=parent.business_line_id;
  else
   line_id:=nullif((i->>'businessLineId')::bigint,0);
   label:=regexp_replace(trim(normalize(i->>'direction',NFKC)),'[[:space:]]+',' ','g');
   if line_id is null and label<>'' then
    select id into line_id from business_lines where team_id=t and lower(name)=lower(label);
    if not found then
     if not private.is_team_admin(t) then raise exception '请管理员新建业务线';end if;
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
  else
   if h->>'status' not in ('continued','canceled') and
    (r.product_actor_id is distinct from nullif((i->>'productActorId')::bigint,0) or r.engineer_id is distinct from nullif((i->>'engineerId')::bigint,0))
    then raise exception '请从待确认事项转交';end if;
   update requirements set title=trim(i->>'title'),category=i->>'category',direction=i->>'direction',business_line_id=line_id,
    version_id=nullif((i->>'versionId')::bigint,0),state=i->>'state',priority=i->>'priority',assignee=i->>'assignee',
    assignee_actor_id=nullif((i->>'assigneeActorId')::bigint,0),labels=i->'labels',squad_id=nullif((i->>'squadId')::bigint,0),
    background=i->>'background',implementation=i->>'implementation',scope=i->>'scope',acceptance=i->>'acceptance',source_url=i->>'sourceUrl',
    planned_date=nullif(i->>'plannedDate','')::date,product_actor_id=nullif((i->>'productActorId')::bigint,0),engineer_id=nullif((i->>'engineerId')::bigint,0)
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

create function private.batch_command(t bigint,c jsonb,me bigint) returns void language plpgsql set search_path=pg_catalog,public as $$
declare
 ids bigint[]:=array(select distinct value::bigint from jsonb_array_elements_text(c->'ids'));
 moving boolean:=c?'versionId' or c?'businessLineId';r requirements;v versions; d date; a team_actors;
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
  if d<nullif(v.start_date,'')::date or d>nullif(v.release_date,'')::date then
   case c->>'dates'
    when 'keep' then null;
    when 'clear' then d:=null;
    when 'clamp' then d:=least(greatest(d,nullif(v.start_date,'')::date),nullif(v.release_date,'')::date);
    else raise exception '计划日越界，请选择处理方式';end case;
  end if;
  update requirements set version_id=case when c?'versionId' then v.id else version_id end,
   business_line_id=case when c?'businessLineId' then nullif((c->>'businessLineId')::bigint,0) else business_line_id end,
   direction=case when c?'businessLineId' then '' else direction end,
   planned_date=case when id=any(ids) and c?'plannedDate' then nullif(c->>'plannedDate','')::date else d end,
   assignee_actor_id=case when id=any(ids) and c?'assigneeActorId' then a.id else assignee_actor_id end,
   assignee=case when id=any(ids) and c?'assigneeActorId' then coalesce(a.display_name,'') else assignee end,
   squad_id=case when id=any(ids) and c?'squadId' then nullif((c->>'squadId')::bigint,0) else squad_id end
   where id=r.id;
  insert into requirement_logs(team_id,requirement_id,actor_id,kind,text) values(t,r.id,me,'system','调整范围、负责人或计划日');
 end loop;
end $$;

create function private.check_capacity(t bigint, overrides boolean, changed bigint[]) returns void language plpgsql set search_path=pg_catalog,public as $$
begin
 if exists(select 1 from version_assignments a join versions v on a.version_id=v.id where a.team_id=t and
  (a.start_date<nullif(v.start_date,'')::date or a.end_date>nullif(v.release_date,'')::date or exists(
    select 1 from version_assignments b where b.team_id=t and a.version_id=b.version_id and a.actor_id=b.actor_id and a.id<>b.id
    and a.start_date<=b.end_date and a.end_date>=b.start_date))) then raise exception '排期越界或同版重叠';end if;
 if not coalesce(overrides,false) and exists(
  with active as (select a.* from version_assignments a join versions v on v.id=a.version_id where a.team_id=t and v.state='open')
  select 1 from active a join active b on a.actor_id=b.actor_id and a.start_date between b.start_date and b.end_date
  group by a.id having sum(b.percent)>100 and bool_or(b.id=any(changed))
 ) then raise exception '跨版本投入超过 100%%，请重新确认';end if;
end $$;

create function private.assign_command(t bigint,c jsonb) returns void language plpgsql set search_path=pg_catalog,public as $$
declare j jsonb; a version_assignments; changed bigint[]:='{}'; sid bigint; vid bigint; aid bigint; pct int; rid bigint;
begin
 for rid in select value::bigint from jsonb_array_elements_text(c->'remove') loop
  delete from version_assignments where team_id=t and id=rid returning * into strict a;
  perform private.check_open(t,a.version_id);
 end loop;
 for j in select value from jsonb_array_elements(c->'save') loop
  vid:=(j->>'versionId')::bigint;aid:=(j->>'actorId')::bigint;sid:=nullif((j->>'squadId')::bigint,0);pct:=nullif((j->>'percent')::int,0);
  perform private.check_open(t,vid);
  if not private.valid_actor(t,aid) then raise exception '成员不可用';end if;
  rid:=(j->>'id')::bigint;
  if rid>0 then
   update version_assignments set actor_id=aid,role=j->>'role',start_date=nullif(j->>'startDate','')::date,
    end_date=nullif(j->>'endDate','')::date,percent=pct,squad_id=sid,revision=revision+1
    where id=rid and team_id=t and version_id=vid and revision=(j->>'revision')::bigint;
   if not found then raise exception '排期修订冲突';end if;
  else
   if sid is not null and not exists(select 1 from team_squad_actors where team_id=t and actor_id=aid and squad_id=sid)
    then raise exception '小队名单已变化';end if;
   insert into version_assignments(team_id,version_id,actor_id,role,start_date,end_date,percent,squad_id)
    values(t,vid,aid,j->>'role',nullif(j->>'startDate','')::date,nullif(j->>'endDate','')::date,pct,sid) returning id into rid;
  end if;
  changed:=array_append(changed,rid);
 end loop;
 perform private.check_capacity(t,(c->>'confirmOverload')::boolean,changed);
end $$;
