-- Keep the existing workspace_command membership, revision, idempotency and
-- release checks. Apply the selected dates in the same write as the version.
create or replace function private.batch_command(t bigint, c jsonb, me bigint) returns void
language plpgsql set search_path=pg_catalog,public as $$
declare
 ids bigint[]; slot jsonb;
 moving boolean;r requirements;v versions; d date; a team_actors;
 st text; et text;
begin
 if c?'schedule' then
  c:=c->'schedule';
  if c->>'kind' is distinct from 'batch' or jsonb_typeof(c->'scheduleById') is distinct from 'object'
  then raise exception '计划日无效';end if;
 end if;
 ids:=array(select distinct value::bigint from jsonb_array_elements_text(c->'ids'));
 moving:=c?'versionId' or c?'businessLineId';
 if cardinality(ids)=0 or (select count(*) from requirements where team_id=t and id=any(ids))<>cardinality(ids)
 then raise exception '所选需求不存在';end if;
 if moving and exists(select 1 from requirements where team_id=t and id=any(ids) and parent_id is not null and not parent_id=any(ids))
 then raise exception '请移动父需求';end if;
 if c?'scheduleById' and (jsonb_typeof(c->'versionId') is distinct from 'number' or c->>'dates' is distinct from 'keep' or exists (
  select jsonb_object_keys(c->'scheduleById')
  except select id::text from requirements where team_id=t and (id=any(ids) or parent_id=any(ids))
 )) then raise exception '需求已变化';end if;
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
  slot:=c->'scheduleById'->(r.id::text);
  if slot is not null then
   if jsonb_typeof(slot->'plannedDate') is distinct from 'string'
    or slot->>'plannedDate' !~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$'
    or jsonb_typeof(slot->'plannedStartTime') is distinct from 'string'
    or jsonb_typeof(slot->'plannedEndTime') is distinct from 'string'
   then raise exception '计划时段无效';end if;
   d:=nullif(slot->>'plannedDate','')::date;
   st:=nullif(slot->>'plannedStartTime','');
   et:=nullif(slot->>'plannedEndTime','');
   if (d is null and st is not null) or st !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or (et is not null and (st is null or et<=st or et !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'))
   then raise exception '计划时段无效';end if;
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
