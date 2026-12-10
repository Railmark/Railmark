-- Phase 1c: Atomic Squads (Many-to-Many Teams <-> Human/Bot Actors <-> Workflows)
create table if not exists public.team_squads (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.teams(id) on delete cascade,
  name text not null check (char_length(btrim(name)) > 0),
  issue_prefix text not null default 'SQ' check (issue_prefix ~ '^[A-Z][A-Z0-9]{0,7}$'),
  description text not null default '',
  default_workflow_id bigint references public.team_workflows(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.team_squad_actors (
  squad_id bigint not null references public.team_squads(id) on delete cascade,
  actor_id bigint not null references public.team_actors(id) on delete cascade,
  team_id bigint not null references public.teams(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (squad_id, actor_id)
);

create index if not exists team_squads_team_idx on public.team_squads (team_id);
create index if not exists team_squads_workflow_idx on public.team_squads (default_workflow_id);
create index if not exists team_squad_actors_team_idx on public.team_squad_actors (team_id);
create index if not exists team_squad_actors_actor_idx on public.team_squad_actors (actor_id);

alter table public.team_invites
  add column if not exists target_squad_ids bigint[] not null default '{}';

alter table public.team_squads enable row level security;
alter table public.team_squad_actors enable row level security;

create policy team_squads_select on public.team_squads for select to authenticated
  using ((select private.is_team_member(team_id)));
create policy team_squads_insert on public.team_squads for insert to authenticated
  with check ((select private.is_team_admin(team_id)));
create policy team_squads_update on public.team_squads for update to authenticated
  using ((select private.is_team_admin(team_id))) with check ((select private.is_team_admin(team_id)));
create policy team_squads_delete on public.team_squads for delete to authenticated
  using ((select private.is_team_admin(team_id)));

create policy team_squad_actors_select on public.team_squad_actors for select to authenticated
  using ((select private.is_team_member(team_id)));
create policy team_squad_actors_insert on public.team_squad_actors for insert to authenticated
  with check ((select private.is_team_admin(team_id)));
create policy team_squad_actors_update on public.team_squad_actors for update to authenticated
  using ((select private.is_team_admin(team_id))) with check ((select private.is_team_admin(team_id)));
create policy team_squad_actors_delete on public.team_squad_actors for delete to authenticated
  using ((select private.is_team_admin(team_id)));

create or replace function public.accept_team_invite(p_token text, p_display_name text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_inv public.team_invites%rowtype;
  v_name text := coalesce(nullif(btrim(p_display_name), ''), '新成员');
  v_actor_id bigint;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select * into v_inv from public.team_invites
    where token = p_token and used_at is null and expires_at > now() for update;
  if v_inv.id is null then raise exception '邀请链接无效或已过期'; end if;

  insert into public.team_members (team_id, user_id, role)
    values (v_inv.team_id, v_uid, v_inv.role)
    on conflict (team_id, user_id) do nothing;

  if v_inv.target_actor_id is not null then
    update public.team_actors
      set user_id = v_uid, display_name = coalesce(nullif(btrim(p_display_name), ''), display_name)
      where id = v_inv.target_actor_id and team_id = v_inv.team_id and kind = 'human' and user_id is null
      returning id into v_actor_id;
  end if;

  if v_actor_id is null then
    select id into v_actor_id from public.team_actors
      where team_id = v_inv.team_id and user_id = v_uid limit 1;
  end if;

  if v_actor_id is null then
    insert into public.team_actors (team_id, kind, user_id, display_name)
      values (v_inv.team_id, 'human', v_uid, v_name)
      returning id into v_actor_id;
  end if;

  if coalesce(array_length(v_inv.target_squad_ids, 1), 0) > 0 and v_actor_id is not null then
    insert into public.team_squad_actors (squad_id, actor_id, team_id)
      select s.id, v_actor_id, v_inv.team_id
      from public.team_squads s
      where s.team_id = v_inv.team_id and s.id = any(v_inv.target_squad_ids)
      on conflict do nothing;
  end if;

  update public.team_invites set used_by = v_uid, used_at = now() where id = v_inv.id;
  return v_inv.team_id;
end;
$$;

create or replace function public.allocate_issue_key(p_team_id bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_key text;
begin
  if not (select private.is_team_member(p_team_id)) then
    raise exception 'Not a team member';
  end if;
  update public.teams
    set issue_seq = issue_seq + 1
    where id = p_team_id
    returning issue_prefix || '-' || issue_seq into v_key;
  if v_key is null then
    raise exception 'Team not found';
  end if;
  return v_key;
end;
$$;

revoke all on function public.allocate_issue_key(bigint) from public, anon;
grant execute on function public.allocate_issue_key(bigint) to authenticated;

create or replace function public.create_team_with_owner(p_name text, p_prefix text, p_owner_name text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_team_id bigint;
  v_squad_id bigint;
  v_prefix text := upper(coalesce(nullif(btrim(p_prefix), ''), 'RM'));
  v_owner text := coalesce(nullif(btrim(p_owner_name), ''), '管理员');
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  insert into public.teams (name, issue_prefix, created_by)
    values (btrim(p_name), v_prefix, v_uid) returning id into v_team_id;
  insert into public.team_members (team_id, user_id, role)
    values (v_team_id, v_uid, 'owner');
  insert into public.team_actors (team_id, kind, user_id, display_name)
    values (v_team_id, 'human', v_uid, v_owner);
  insert into public.team_actors (team_id, kind, display_name, bot_role, bot_engine, trigger_mode) values
    (v_team_id, 'bot', '需求分析 Bot', 'planner', 'grok', 'manual'),
    (v_team_id, 'bot', '编码 Bot', 'coder', 'codex', 'manual'),
    (v_team_id, 'bot', '测试验收 Bot', 'verifier', 'claude', 'manual');
  insert into public.team_squads (team_id, name, issue_prefix, description)
    values (v_team_id, '核心交付小队', 'CORE', '默认交付小队，可随时增减成员与 Bot。')
    returning id into v_squad_id;
  insert into public.team_squad_actors (squad_id, actor_id, team_id)
    select v_squad_id, a.id, v_team_id
    from public.team_actors a
    where a.team_id = v_team_id;
  return v_team_id;
end;
$$;
