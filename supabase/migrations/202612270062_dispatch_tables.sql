-- Only the authenticated RPC may read credentials, jobs or ledger rows.
create table private.dispatch_nodes (
  team_id bigint references public.teams(id) on delete cascade,
  id uuid, owner_id uuid not null, proof bytea not null, name text not null check (length(name) between 1 and 96),
  mode text not null check(mode in ('team','personal')),
  kind text not null default 'computer' check(kind in ('computer','cloud')),
  protocol int not null default 1, engines text[] not null, last_seen timestamptz not null default clock_timestamp(),
  preferred boolean not null default false, revoked boolean not null default false,
  primary key(team_id,id)
);
create unique index dispatch_preferred on private.dispatch_nodes(team_id,owner_id) where preferred and not revoked;
create table private.dispatch_policy (
  team_id bigint, bot_id bigint, generation uuid not null default gen_random_uuid(),
  mode text not null check(mode in ('team','personal')), node_id uuid,
  model text not null check(model ~ '^[A-Za-z0-9][A-Za-z0-9_.:/@+\[\]-]{0,127}$'),
  meter text not null check(meter in ('amount','calls')), max_cost numeric,
  primary key(team_id,bot_id),
  foreign key(team_id,bot_id) references public.team_actors(team_id,id) on delete cascade,
  foreign key(team_id,node_id) references private.dispatch_nodes(team_id,id) on delete cascade,
  check((mode='team')=(node_id is not null)),
  check((meter='calls' and max_cost is null) or (meter='amount' and max_cost is not null and max_cost>0 and max_cost<=100000000))
);
create table private.dispatch_limits (
  team_id bigint primary key references public.teams(id) on delete cascade,
  currency text not null check(currency in ('CNY','USD')), zone text not null,
  amount numeric not null check(amount between 0 and 100000000),
  calls int not null check(calls between 0 and 100000000)
);
-- A job is one attempt. Started requests keep their reservation until
-- acknowledged, including across a lost connection and manual reconciliation.
create table private.dispatch_jobs (
  team_id bigint references public.teams(id) on delete cascade,
  id uuid, seq bigint generated always as identity,
  requirement_id bigint not null, comment_id uuid, session_id text,
  requester uuid not null, requester_name text not null, bot_id bigint not null, node_id uuid,
  version text not null, mode text not null, engine text not null, model text not null,
  status text not null check(status in ('queued','claimed','started','answered','failed','expired','unknown')),
  reason text, reply_id uuid, created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null, started boolean not null default false,
  month date not null, currency text not null, meter text not null, max_cost numeric,
  tokens bigint check(tokens between 0 and 9007199254740991), cost numeric check(cost between 0 and 1000000000),
  reconciled_by uuid, reconciled_at timestamptz,
  primary key(team_id,id), check((comment_id is null)<>(session_id is null))
);
create index dispatch_jobs_comment on private.dispatch_jobs(team_id,comment_id,bot_id,seq desc);
create index dispatch_jobs_month on private.dispatch_jobs(team_id,month,mode);
create index dispatch_jobs_active on private.dispatch_jobs(team_id,node_id,seq)
  where status in ('queued','claimed','started');
create index dispatch_jobs_req on private.dispatch_jobs(team_id,requirement_id,seq desc);
create unique index dispatch_one_answer on private.dispatch_jobs(team_id,comment_id,bot_id)
  where comment_id is not null and status in ('queued','claimed','started','answered','unknown');
revoke all on private.dispatch_nodes, private.dispatch_policy, private.dispatch_limits, private.dispatch_jobs
  from public,anon,authenticated;

-- Do not revive device authorizations when a former member rejoins.
create function private.dispatch_depart() returns trigger
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  update private.dispatch_nodes set revoked=true,preferred=false
    where team_id=old.team_id and owner_id=old.user_id and not revoked
    and (tg_op='DELETE' or mode='team' and new.role not in ('owner','admin'));
  update private.dispatch_jobs set status='failed',reason='执行电脑已解绑'
    where team_id=old.team_id and status in ('queued','claimed')
    and node_id in (select id from private.dispatch_nodes where team_id=old.team_id and revoked and owner_id=old.user_id);
  if tg_op='DELETE' then
    update private.dispatch_jobs set status='unknown',reason='提问人已离队，请核对用量'
      where team_id=old.team_id and requester=old.user_id and status='started';
    update private.dispatch_jobs set status='failed',reason='提问人已离队'
      where team_id=old.team_id and requester=old.user_id and status in ('queued','claimed');
  end if;
  return null;
end $$;
revoke all on function private.dispatch_depart() from public,anon,authenticated;
create trigger dispatch_depart after delete or update of role on public.team_members
  for each row execute function private.dispatch_depart();

-- Optional Realtime wake-up. No task content, heartbeat, or credential
-- broadcasts. The node must prove possession again when claiming.
create table public.dispatch_signals (
  team_id bigint, node_id uuid, job_id uuid not null, primary key(team_id,node_id),
  foreign key(team_id,node_id) references private.dispatch_nodes(team_id,id) on delete cascade
);
alter table public.dispatch_signals enable row level security;
revoke all on public.dispatch_signals from public,anon,authenticated;
grant select on public.dispatch_signals to authenticated;
create function private.dispatch_owner(t bigint,n uuid) returns boolean
language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select exists(select 1 from private.dispatch_nodes
    where team_id=t and id=n and owner_id=auth.uid() and not revoked)
$$;
revoke all on function private.dispatch_owner(bigint,uuid) from public,anon;
grant execute on function private.dispatch_owner(bigint,uuid) to authenticated;
create policy dispatch_owner on public.dispatch_signals for select to authenticated
  using(private.dispatch_owner(team_id,node_id));
do $$begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    alter publication supabase_realtime add table public.dispatch_signals;
  end if;
end$$;
