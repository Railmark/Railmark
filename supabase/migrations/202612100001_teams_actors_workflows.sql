-- Phase 1: Teams, Human/Bot Actors, Invites & Visual Bot Workflows
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table if not exists public.teams (
  id bigint generated always as identity primary key,
  name text not null check (char_length(btrim(name)) > 0),
  issue_prefix text not null default 'RM' check (issue_prefix ~ '^[A-Z][A-Z0-9]{0,7}$'),
  issue_seq bigint not null default 0,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.team_members (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  unique (team_id, user_id)
);

create table if not exists public.team_actors (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.teams(id) on delete cascade,
  kind text not null check (kind in ('human', 'bot')),
  user_id uuid references auth.users(id) on delete set null,
  display_name text not null check (char_length(btrim(display_name)) > 0),
  email text not null default '',
  bot_role text not null default '' check (bot_role in ('', 'planner', 'coder', 'verifier', 'custom')),
  bot_engine text not null default '' check (bot_engine in ('', 'codex', 'claude', 'grok')),
  bot_prompt text not null default '',
  trigger_mode text not null default 'manual' check (trigger_mode in ('manual', 'auto')),
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.team_invites (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.teams(id) on delete cascade,
  token text not null unique,
  role text not null default 'member' check (role in ('admin', 'member')),
  target_actor_id bigint references public.team_actors(id) on delete set null,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  expires_at timestamptz not null default (now() + interval '7 days'),
  used_by uuid references auth.users(id) on delete set null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.team_workflows (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.teams(id) on delete cascade,
  name text not null check (char_length(btrim(name)) > 0),
  description text not null default '',
  is_default boolean not null default false,
  enabled boolean not null default true,
  graph_json jsonb not null default '{"nodes":[],"edges":[]}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists team_members_team_user_idx on public.team_members (team_id, user_id);
create index if not exists team_members_user_idx on public.team_members (user_id);
create index if not exists team_actors_team_kind_idx on public.team_actors (team_id, kind);
create index if not exists team_actors_user_idx on public.team_actors (user_id);
create index if not exists team_invites_team_idx on public.team_invites (team_id);
create index if not exists team_workflows_team_idx on public.team_workflows (team_id);

create or replace function private.is_team_member(p_team_id bigint)
returns boolean language sql security definer set search_path = '' as $$
  select exists (
    select 1 from public.team_members m
    where m.team_id = p_team_id and m.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_team_admin(p_team_id bigint)
returns boolean language sql security definer set search_path = '' as $$
  select exists (
    select 1 from public.team_members m
    where m.team_id = p_team_id and m.user_id = (select auth.uid()) and m.role in ('owner', 'admin')
  );
$$;

revoke all on function private.is_team_member(bigint) from public, anon, service_role;
revoke all on function private.is_team_admin(bigint) from public, anon, service_role;
grant execute on function private.is_team_member(bigint) to authenticated;
grant execute on function private.is_team_admin(bigint) to authenticated;

alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.team_actors enable row level security;
alter table public.team_invites enable row level security;
alter table public.team_workflows enable row level security;

create policy teams_select on public.teams for select to authenticated
  using ((select private.is_team_member(id)));
create policy teams_insert on public.teams for insert to authenticated
  with check ((select auth.uid()) = created_by);
create policy teams_update on public.teams for update to authenticated
  using ((select private.is_team_admin(id))) with check ((select private.is_team_admin(id)));
create policy teams_delete on public.teams for delete to authenticated
  using ((select private.is_team_admin(id)));

create policy team_members_select on public.team_members for select to authenticated
  using ((select private.is_team_member(team_id)));
create policy team_members_insert on public.team_members for insert to authenticated
  with check ((select private.is_team_admin(team_id)));
create policy team_members_update on public.team_members for update to authenticated
  using ((select private.is_team_admin(team_id))) with check ((select private.is_team_admin(team_id)));
create policy team_members_delete on public.team_members for delete to authenticated
  using ((select private.is_team_admin(team_id)));

create policy team_actors_select on public.team_actors for select to authenticated
  using ((select private.is_team_member(team_id)));
create policy team_actors_insert on public.team_actors for insert to authenticated
  with check (
    (kind = 'human' and (select private.is_team_member(team_id)))
    or (kind = 'bot' and (select private.is_team_admin(team_id)))
  );
create policy team_actors_update on public.team_actors for update to authenticated
  using ((select private.is_team_admin(team_id))) with check ((select private.is_team_admin(team_id)));
create policy team_actors_delete on public.team_actors for delete to authenticated
  using ((select private.is_team_admin(team_id)));

create policy team_invites_select on public.team_invites for select to authenticated
  using ((select private.is_team_admin(team_id)));
create policy team_invites_insert on public.team_invites for insert to authenticated
  with check ((select private.is_team_admin(team_id)));
create policy team_invites_delete on public.team_invites for delete to authenticated
  using ((select private.is_team_admin(team_id)));

create policy team_workflows_select on public.team_workflows for select to authenticated
  using ((select private.is_team_member(team_id)));
create policy team_workflows_insert on public.team_workflows for insert to authenticated
  with check ((select private.is_team_admin(team_id)));
create policy team_workflows_update on public.team_workflows for update to authenticated
  using ((select private.is_team_admin(team_id))) with check ((select private.is_team_admin(team_id)));
create policy team_workflows_delete on public.team_workflows for delete to authenticated
  using ((select private.is_team_admin(team_id)));

create or replace function public.create_team_with_owner(p_name text, p_prefix text, p_owner_name text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_team_id bigint;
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
  return v_team_id;
end;
$$;

create or replace function public.accept_team_invite(p_token text, p_display_name text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_inv public.team_invites%rowtype;
  v_name text := coalesce(nullif(btrim(p_display_name), ''), '新成员');
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select * into v_inv from public.team_invites
    where token = p_token and used_at is null and expires_at > now() for update;
  if v_inv.id is null then raise exception '邀请链接无效或已过期'; end if;
  insert into public.team_members (team_id, user_id, role)
    values (v_inv.team_id, v_uid, v_inv.role)
    on conflict (team_id, user_id) do nothing;
  if v_inv.target_actor_id is not null then
    update public.team_actors set user_id = v_uid, display_name = coalesce(nullif(btrim(p_display_name), ''), display_name)
      where id = v_inv.target_actor_id and team_id = v_inv.team_id and kind = 'human' and user_id is null;
  else
    insert into public.team_actors (team_id, kind, user_id, display_name)
      select v_inv.team_id, 'human', v_uid, v_name
      where not exists (select 1 from public.team_actors where team_id = v_inv.team_id and user_id = v_uid);
  end if;
  update public.team_invites set used_by = v_uid, used_at = now() where id = v_inv.id;
  return v_inv.team_id;
end;
$$;

revoke all on function public.create_team_with_owner(text, text, text) from public, anon;
revoke all on function public.accept_team_invite(text, text) from public, anon;
grant execute on function public.create_team_with_owner(text, text, text) to authenticated;
grant execute on function public.accept_team_invite(text, text) to authenticated;
