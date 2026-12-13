-- Expand bot engines and add structured bot_config (roleLabel, modelOverride, customCommand, skills)
alter table public.team_actors
  drop constraint if exists team_actors_bot_engine_check;

alter table public.team_actors
  add constraint team_actors_bot_engine_check
  check (bot_engine in ('', 'codex', 'claude', 'opencode', 'gemini', 'cursor', 'grok', 'custom'));

alter table public.team_actors
  add column if not exists bot_config jsonb not null default '{}'::jsonb;
