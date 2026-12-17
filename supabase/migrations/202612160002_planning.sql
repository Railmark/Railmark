-- Additive migration after the squad bridge. Existing IDs stay in their original tables.
alter table public.team_actors add column jobs text[] not null default '{}';
alter table public.teams add column planning_revision bigint not null default 0;
alter table public.versions add column owner_id bigint, add column revision bigint not null default 1,
  add foreign key(team_id,owner_id) references public.team_actors(team_id,id);

create table public.business_lines(
 team_id bigint not null references public.teams(id) on delete cascade,
 id bigint generated always as identity primary key, unique(team_id,id),
 name text not null check (length(trim(name))>0), description text not null default '',
 tone text not null default 'indigo', archived_at timestamptz, owner_id bigint,
 foreign key(team_id,owner_id) references public.team_actors(team_id,id));
create unique index business_line_name on public.business_lines(team_id,lower(name));
create table public.business_line_versions(
 team_id bigint not null, business_line_id bigint not null, version_id bigint not null, goal text not null default '', owner_id bigint,
 primary key(team_id,business_line_id,version_id),
 foreign key(team_id,business_line_id) references public.business_lines(team_id,id),
 foreign key(team_id,version_id) references public.versions(team_id,id),
 foreign key(team_id,owner_id) references public.team_actors(team_id,id));
create table public.version_assignments(
 team_id bigint not null, id bigint generated always as identity primary key,version_id bigint not null,actor_id bigint not null,
 role text not null default '',start_date date,end_date date,percent int,revision bigint not null default 1,squad_id bigint,
 foreign key(team_id,version_id) references public.versions(team_id,id),
 foreign key(team_id,actor_id) references public.team_actors(team_id,id),
 foreign key(team_id,squad_id) references public.team_squads(team_id,id) on delete set null (squad_id),
 check ((start_date is null and end_date is null and percent is null) or
   (start_date is not null and end_date is not null and percent is not null and start_date<=end_date and percent between 1 and 100)));
create unique index assignment_pending on public.version_assignments(team_id,actor_id,version_id) where start_date is null;
create index assignment_dates on public.version_assignments(team_id,actor_id,start_date,end_date);
create index assignment_version on public.version_assignments(team_id,version_id);
alter table public.requirements alter column version_id drop not null,
 add column business_line_id bigint, add column product_actor_id bigint,add column engineer_id bigint, add column planned_date date,
 add column revision bigint not null default 1,
 add foreign key(team_id,business_line_id) references public.business_lines(team_id,id),
 add foreign key(team_id,assignee_actor_id) references public.team_actors(team_id,id),
 add foreign key(team_id,product_actor_id) references public.team_actors(team_id,id),
 add foreign key(team_id,engineer_id) references public.team_actors(team_id,id),
 add foreign key(team_id,parent_id) references public.requirements(team_id,id);
create index requirements_scope on public.requirements(team_id,business_line_id,version_id);
create table public.handoff_events(
 id bigint generated always as identity primary key,team_id bigint not null,requirement_id bigint not null,
 body jsonb not null,source jsonb not null,
 foreign key(team_id,requirement_id) references public.requirements(team_id,id));
create index decision_history on public.handoff_events(team_id,requirement_id,id desc);
create table public.planning_ops(
 team_id bigint not null references public.teams(id) on delete cascade, operation_id text not null,
 user_id uuid not null,command jsonb not null,result bigint not null, created_at timestamptz not null default now(),
 primary key(team_id,operation_id));

insert into public.business_lines(team_id,name)
select team_id,min(normalized) from (select team_id,regexp_replace(trim(normalize(direction,NFKC)),'[[:space:]]+',' ','g') normalized
 from public.requirements) r where normalized<>'' group by team_id,lower(normalized);
update public.requirements r set business_line_id=b.id from public.business_lines b where b.team_id=r.team_id
 and lower(b.name)=lower(regexp_replace(trim(normalize(r.direction,NFKC)),'[[:space:]]+',' ','g'));
update public.requirements r set assignee_actor_id=a.id from (
 select team_id,display_name,min(id) id from public.team_actors group by team_id,display_name having count(*)=1
) a where r.team_id=a.team_id and r.assignee_actor_id is null and r.assignee=a.display_name;
insert into public.business_line_versions(team_id,business_line_id,version_id)
 select distinct team_id,business_line_id,version_id from public.requirements where parent_id is null and business_line_id is not null;

do $$ declare t text;
begin
 foreach t in array array['business_lines','business_line_versions','version_assignments','handoff_events','planning_ops'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from authenticated,anon',t);
  if t<>'planning_ops' then
   execute format('grant select on public.%I to authenticated',t);
   execute format('create policy planning_member_read on public.%I for select to authenticated using (private.is_team_member(team_id))',t);
  end if;
 end loop;
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  foreach t in array array['business_lines','business_line_versions','version_assignments','handoff_events','team_members','teams'] loop
   if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
    execute format('alter publication supabase_realtime add table public.%I',t);
   end if;
  end loop;
 end if;
end $$;
revoke insert,update,delete on public.requirements, public.versions,public.deliveries from authenticated,anon;
revoke insert,update,delete on public.team_squads,public.team_squad_actors from authenticated,anon;
revoke update,delete on public.team_members from authenticated,anon;
revoke update on public.teams from authenticated,anon;
grant update(name,issue_prefix) on public.teams to authenticated;
revoke delete,update on public.requirement_logs from authenticated,anon;
create policy actor_guard on public.team_actors as restrictive for update to authenticated
 using(kind='bot' and private.is_team_admin(team_id)) with check(kind='bot' and private.is_team_admin(team_id));
create policy actor_delete_guard on public.team_actors as restrictive for delete to authenticated using(kind='bot' and private.is_team_admin(team_id));
create policy actor_insert_guard on public.team_actors as restrictive for insert to authenticated with check(kind='bot' and private.is_team_admin(team_id) and user_id is null);
create policy member_insert_guard on public.team_members as restrictive for insert to authenticated with check(false);
create policy log_insert_guard on public.requirement_logs as restrictive for insert to authenticated with check(kind='note' and exists(
 select 1 from public.team_actors a where a.id=actor_id and a.team_id=requirement_logs.team_id and a.user_id=auth.uid() and a.enabled and a.kind='human'));

create or replace function private.valid_actor(t bigint,a bigint,claimed boolean default false,human boolean default true)
returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from public.team_actors x where x.team_id=t and x.id=a and x.enabled and (not human or x.kind='human')
 and (not claimed or exists(select 1 from public.team_members m where m.team_id=t and m.user_id=x.user_id)))
$$;
create or replace function private.check_actor(t bigint,a bigint) returns void language plpgsql set search_path='' as $$
begin if a is not null and a<>0 and not private.valid_actor(t,a) then raise exception '成员不可用';end if;end $$;
create or replace function private.check_open(t bigint,v bigint) returns void language plpgsql set search_path='' as $$
begin if v is not null and v<>0 and not exists(select 1 from public.versions where team_id=t and id=v and state='open') then
 raise exception '版本无效或已发布';end if;end $$;

create or replace function private.requirement_guard() returns trigger language plpgsql set search_path=pg_catalog,public as $$
declare p requirements;
begin
 if tg_op='UPDATE' and (to_jsonb(new)-'latest_log'-'updated_at')=(to_jsonb(old)-'latest_log'-'updated_at') then return new;end if;
 if tg_op<>'INSERT' then perform private.check_open(old.team_id,old.version_id);end if;
 if tg_op='DELETE' then return old;end if;
 perform private.check_open(new.team_id,new.version_id);
 if new.parent_id is not null then
  select * into strict p from requirements where team_id=new.team_id and id=new.parent_id;
  if p.parent_id is not null or p.id=new.id then raise exception '不支持二级子任务';end if;
  if tg_op='UPDATE' and (p.version_id is distinct from new.version_id or p.business_line_id is distinct from new.business_line_id)
   then raise exception '请随父需求移动';end if;
  new.version_id:=p.version_id;new.business_line_id:=p.business_line_id;new.direction:=p.direction;
  if tg_op='INSERT' then new.squad_id:=coalesce(new.squad_id,p.squad_id);end if;
 end if;
 if new.business_line_id is not null and new.business_line_id is distinct from old.business_line_id and
 not exists(select 1 from business_lines where team_id=new.team_id and id=new.business_line_id and archived_at is null)
 then raise exception '业务线无效或已归档';end if;
 if new.assignee_actor_id is not null and new.assignee_actor_id is distinct from old.assignee_actor_id
 and not private.valid_actor(new.team_id,new.assignee_actor_id,false,false) then raise exception '无效指派';end if;
 if new.product_actor_id is distinct from old.product_actor_id then perform private.check_actor(new.team_id,new.product_actor_id);end if;
 if new.engineer_id is distinct from old.engineer_id then perform private.check_actor(new.team_id,new.engineer_id);end if;
 if new.workflow_id is not null and not exists(select 1 from team_workflows where team_id=new.team_id and id=new.workflow_id) then raise exception '编排流不属于本团队';end if;
 if new.parent_id is null and new.version_id is not null and new.business_line_id is not null then
  insert into business_line_versions(team_id,business_line_id,version_id) values(new.team_id,new.business_line_id,new.version_id) on conflict do nothing;
 end if;
 new.updated_at:=now();new.revision:=coalesce(old.revision,0)+1;
 return new;
end $$;
create trigger requirement_guard before insert or update or delete on public.requirements for each row execute function private.requirement_guard();
