-- Phase 1 Dual-Sync: antigravity engine check, requirements.squad_id, and Supabase Realtime publication

alter table public.team_actors
  drop constraint if exists team_actors_bot_engine_check;

alter table public.team_actors
  add constraint team_actors_bot_engine_check
  check (bot_engine in ('', 'codex', 'claude', 'opencode', 'gemini', 'antigravity', 'cursor', 'grok', 'custom'));

alter table public.requirements
  add column if not exists squad_id bigint references public.team_squads(id) on delete set null;

create index if not exists requirements_squad_idx on public.requirements (squad_id);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'requirements_same_team_squad_fkey'
      and conrelid = 'public.requirements'::regclass
  ) then
    alter table public.requirements
      add constraint requirements_same_team_squad_fkey
      foreign key (team_id, squad_id) references public.team_squads (team_id, id);
  end if;
end
$$;

do $$
declare
  tbl text;
  realtime_tables text[] := array[
    'versions',
    'projects',
    'requirements',
    'deliveries',
    'requirement_logs',
    'agent_runs',
    'team_actors',
    'team_squads',
    'team_squad_actors',
    'team_workflows'
  ];
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    return;
  end if;
  foreach tbl in array realtime_tables loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end
$$;
