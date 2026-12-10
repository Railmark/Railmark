-- Covering indexes for foreign keys reported by Supabase performance advisor
create index if not exists agent_runs_bot_actor_idx on public.agent_runs (bot_actor_id);
create index if not exists agent_runs_requirement_idx on public.agent_runs (requirement_id);
create index if not exists agent_runs_workflow_idx on public.agent_runs (workflow_id);
create index if not exists deliveries_project_idx on public.deliveries (project_id);
create index if not exists req_logs_actor_idx on public.requirement_logs (actor_id);
create index if not exists req_logs_team_idx on public.requirement_logs (team_id);
create index if not exists requirements_version_idx on public.requirements (version_id);
create index if not exists requirements_workflow_idx on public.requirements (workflow_id);
create index if not exists team_invites_created_by_idx on public.team_invites (created_by);
create index if not exists team_invites_target_actor_idx on public.team_invites (target_actor_id);
create index if not exists team_invites_used_by_idx on public.team_invites (used_by);
create index if not exists teams_created_by_idx on public.teams (created_by);
