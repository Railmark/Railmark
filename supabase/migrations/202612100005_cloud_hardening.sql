-- Harden cloud schema: denormalized latest_log + same-team composite FK integrity
alter table public.requirements
  add column if not exists latest_log text not null default '';

create or replace function public.sync_requirement_latest_log()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.requirements
    set latest_log = new.text, updated_at = now()
    where id = new.requirement_id and team_id = new.team_id;
  return new;
end;
$$;

drop trigger if exists trg_sync_requirement_latest_log on public.requirement_logs;
create trigger trg_sync_requirement_latest_log
  after insert on public.requirement_logs
  for each row execute function public.sync_requirement_latest_log();

alter table public.versions add constraint versions_team_id_id_key unique (team_id, id);
alter table public.projects add constraint projects_team_id_id_key unique (team_id, id);
alter table public.requirements add constraint requirements_team_id_id_key unique (team_id, id);
alter table public.team_squads add constraint team_squads_team_id_id_key unique (team_id, id);
alter table public.team_actors add constraint team_actors_team_id_id_key unique (team_id, id);

alter table public.requirements
  add constraint requirements_same_team_version_fkey
  foreign key (team_id, version_id) references public.versions (team_id, id) on delete cascade;

alter table public.deliveries
  add constraint deliveries_same_team_req_fkey
  foreign key (team_id, requirement_id) references public.requirements (team_id, id) on delete cascade;

alter table public.deliveries
  add constraint deliveries_same_team_project_fkey
  foreign key (team_id, project_id) references public.projects (team_id, id) on delete cascade;

alter table public.requirement_logs
  add constraint req_logs_same_team_req_fkey
  foreign key (team_id, requirement_id) references public.requirements (team_id, id) on delete cascade;

alter table public.team_squad_actors
  add constraint team_squad_actors_same_team_squad_fkey
  foreign key (team_id, squad_id) references public.team_squads (team_id, id) on delete cascade;

alter table public.team_squad_actors
  add constraint team_squad_actors_same_team_actor_fkey
  foreign key (team_id, actor_id) references public.team_actors (team_id, id) on delete cascade;
