-- Cloud Workspace Entities (Versions, Remote-only Projects, Requirements, Deliveries, Logs, Agent Runs)
create table if not exists public.versions (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.teams(id) on delete cascade,
  name text not null check (char_length(btrim(name)) > 0),
  state text not null default 'open' check (state in ('open', 'released')),
  health text not null default 'on_track' check (health in ('on_track', 'at_risk', 'off_track')),
  start_date text not null default '',
  release_date text not null default '',
  description text not null default '',
  sort_order bigint not null default 0,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  unique (team_id, name)
);

create table if not exists public.projects (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.teams(id) on delete cascade,
  name text not null check (char_length(btrim(name)) > 0),
  canonical_remote text not null default '',
  default_group text not null default '' check (default_group in ('', 'frontend', 'backend')),
  default_base_branch text not null default '',
  branch_prefix text not null default '',
  verify_command text not null default '',
  sort_order bigint not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.requirements (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.teams(id) on delete cascade,
  version_id bigint not null references public.versions(id) on delete cascade,
  parent_id bigint references public.requirements(id) on delete cascade,
  issue_key text not null default '',
  title text not null check (char_length(btrim(title)) > 0),
  category text not null default '' check (category in ('', 'business', 'technical')),
  direction text not null default '',
  state text not null default 'todo' check (state in ('backlog', 'todo', 'in_progress', 'in_review', 'testing', 'done', 'canceled')),
  priority text not null default 'none' check (priority in ('none', 'low', 'medium', 'high', 'urgent')),
  assignee text not null default '',
  assignee_actor_id bigint references public.team_actors(id) on delete set null,
  workflow_id bigint references public.team_workflows(id) on delete set null,
  labels jsonb not null default '[]'::jsonb,
  sort_order bigint not null default 0,
  background text not null default '',
  implementation text not null default '',
  scope text not null default '',
  acceptance text not null default '',
  source_url text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.deliveries (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.teams(id) on delete cascade,
  requirement_id bigint not null references public.requirements(id) on delete cascade,
  project_id bigint not null references public.projects(id) on delete cascade,
  group_name text not null check (group_name in ('frontend', 'backend')),
  state text not null default 'todo' check (state in ('backlog', 'todo', 'in_progress', 'in_review', 'testing', 'done', 'canceled')),
  branch text not null default '',
  base_branch text not null default '',
  push_target text not null default '',
  unique (requirement_id, project_id, group_name)
);

create table if not exists public.requirement_logs (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.teams(id) on delete cascade,
  requirement_id bigint not null references public.requirements(id) on delete cascade,
  actor_id bigint references public.team_actors(id) on delete set null,
  kind text not null check (kind in ('system', 'note', 'bot')),
  text text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.agent_runs (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.teams(id) on delete cascade,
  requirement_id bigint not null references public.requirements(id) on delete cascade,
  workflow_id bigint references public.team_workflows(id) on delete set null,
  stage_node_id text not null default '',
  bot_actor_id bigint references public.team_actors(id) on delete set null,
  status text not null default 'queued' check (status in ('queued', 'running', 'passed', 'failed', 'canceled')),
  summary text not null default '',
  output_json jsonb not null default '{}'::jsonb,
  runner_id text not null default '',
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists versions_team_idx on public.versions (team_id);
create index if not exists projects_team_idx on public.projects (team_id);
create index if not exists requirements_team_version_idx on public.requirements (team_id, version_id);
create index if not exists requirements_parent_idx on public.requirements (parent_id);
create index if not exists requirements_actor_idx on public.requirements (assignee_actor_id);
create index if not exists deliveries_team_req_idx on public.deliveries (team_id, requirement_id);
create index if not exists req_logs_req_idx on public.requirement_logs (requirement_id, id desc);
create index if not exists agent_runs_team_status_idx on public.agent_runs (team_id, status);

alter table public.versions enable row level security;
alter table public.projects enable row level security;
alter table public.requirements enable row level security;
alter table public.deliveries enable row level security;
alter table public.requirement_logs enable row level security;
alter table public.agent_runs enable row level security;

create policy versions_member_all on public.versions for all to authenticated
  using ((select private.is_team_member(team_id))) with check ((select private.is_team_member(team_id)));
create policy projects_member_all on public.projects for all to authenticated
  using ((select private.is_team_member(team_id))) with check ((select private.is_team_member(team_id)));
create policy requirements_member_all on public.requirements for all to authenticated
  using ((select private.is_team_member(team_id))) with check ((select private.is_team_member(team_id)));
create policy deliveries_member_all on public.deliveries for all to authenticated
  using ((select private.is_team_member(team_id))) with check ((select private.is_team_member(team_id)));
create policy req_logs_member_all on public.requirement_logs for all to authenticated
  using ((select private.is_team_member(team_id))) with check ((select private.is_team_member(team_id)));
create policy agent_runs_member_all on public.agent_runs for all to authenticated
  using ((select private.is_team_member(team_id))) with check ((select private.is_team_member(team_id)));
