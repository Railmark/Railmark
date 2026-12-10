-- Revoke direct RPC execute on trigger function + add covering indexes for composite FKs
revoke all on function public.sync_requirement_latest_log() from public, anon, authenticated;

create index if not exists deliveries_team_project_idx on public.deliveries (team_id, project_id);
create index if not exists req_logs_team_req_idx on public.requirement_logs (team_id, requirement_id);
create index if not exists team_squad_actors_team_actor_idx on public.team_squad_actors (team_id, actor_id);
create index if not exists team_squad_actors_team_squad_idx on public.team_squad_actors (team_id, squad_id);
