create function public.planning_workspace(t bigint) returns jsonb language sql stable security invoker
set search_path=pg_catalog,public as $$
 select jsonb_build_object(
 'versions',coalesce((select jsonb_agg(v order by sort_order,id) from versions v where team_id=t),'[]'),
 'projects',coalesce((select jsonb_agg(p order by sort_order,id) from projects p where team_id=t),'[]'),
 'requirements',coalesce((select jsonb_agg(r order by sort_order,id) from requirements r where team_id=t),'[]'),
 'deliveries',coalesce((select jsonb_agg(d order by id) from deliveries d where team_id=t),'[]'),
 'planning',jsonb_build_object('revision',planning_revision,
 'lines',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'tone',tone,'description',description,'ownerId',coalesce(owner_id,0),
  'archivedAt',coalesce(archived_at::text,'')) order by id) from business_lines where team_id=t),'[]'),
 'goals',coalesce((select jsonb_agg(jsonb_build_object('versionId',version_id,'businessLineId',business_line_id,'ownerId',coalesce(owner_id,0),'goal',goal))
  from business_line_versions where team_id=t),'[]'),
 'assignments',coalesce((select jsonb_agg(jsonb_build_object('id',id,'actorId',actor_id,'versionId',version_id,'squadId',coalesce(squad_id,0),
 'startDate',coalesce(start_date::text,''),'endDate',coalesce(end_date::text,''),'percent',coalesce(percent,0),'role',role,'revision',revision) order by id)
  from version_assignments where team_id=t),'[]'),
 'handoffs',coalesce((select jsonb_agg(body order by id) from handoff_events where team_id=t),'[]')))
 from teams where id=t and private.is_team_member(t)
$$;
revoke all on function public.planning_workspace(bigint) from public,anon;
grant execute on function public.planning_workspace(bigint) to authenticated;

create or replace function public.accept_team_invite(p_token text,p_display_name text)
returns bigint language plpgsql security definer set search_path=pg_catalog,public as $$
declare uid uuid:=auth.uid();inv team_invites;aid bigint;
begin
 if uid is null then raise exception '请登录';end if;
 select * into inv from team_invites where token=p_token and used_at is null and expires_at>now() for update;
 if not found then raise exception '邀请链接无效或已过期';end if;
 perform 1 from teams where id=inv.team_id for update;
 if exists(select 1 from team_members where user_id=uid and team_id=inv.team_id)
 or exists(select 1 from team_actors where user_id=uid and team_id=inv.team_id)
 then raise exception '当前账号已有成员身份，请核对后再认领';end if;
 if inv.target_actor_id is not null then
  update team_actors set user_id=uid,display_name=coalesce(nullif(trim(p_display_name),''),display_name)
   where team_id=inv.team_id and id=inv.target_actor_id and enabled and kind='human' and user_id is null returning id into aid;
  if not found then raise exception '指定人员已认领或停用';end if;
 else
  insert into team_actors(team_id,kind,user_id,display_name) values(inv.team_id,'human',uid,coalesce(nullif(trim(p_display_name),''),'新成员')) returning id into aid;
 end if;
 insert into team_members(team_id,user_id,role) values(inv.team_id,uid,inv.role);
 insert into team_squad_actors(team_id,actor_id,squad_id) select inv.team_id,aid,unnest(inv.target_squad_ids) on conflict do nothing;
 update team_invites set used_by=uid,used_at=now() where id=inv.id;
 update teams set planning_revision=planning_revision+1 where id=inv.team_id;
 return inv.team_id;
end $$;
