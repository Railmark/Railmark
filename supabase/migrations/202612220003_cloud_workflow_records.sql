-- Phase 1-B: Cloud workflow records, execution leases, and atomic CAS RPC.
create table if not exists public.workflow_records (
  team_id bigint not null references public.teams(id) on delete cascade,
  record_key text not null,
  requirement_id bigint,
  revision bigint not null default 1 check (revision >= 1),
  body text not null,
  updated_at timestamptz not null default now(),
  primary key (team_id, record_key),
  foreign key (team_id, requirement_id) references public.requirements(team_id, id) on delete cascade,
  check (
    case
      when record_key ~ '^req:[1-9][0-9]*$' then requirement_id is not null and record_key = 'req:' || requirement_id::text
      else requirement_id is null and record_key like 'line:%' and char_length(record_key) between 6 and 1024
    end
  )
);

create index if not exists workflow_records_team_req_idx
  on public.workflow_records (team_id, requirement_id)
  where requirement_id is not null;

create table if not exists public.workflow_leases (
  team_id bigint not null,
  record_key text not null,
  owner text not null check (char_length(owner) between 1 and 128),
  expires_at timestamptz not null,
  primary key (team_id, record_key),
  foreign key (team_id, record_key) references public.workflow_records(team_id, record_key) on delete cascade
);

alter table public.workflow_records enable row level security;
alter table public.workflow_leases enable row level security;

revoke all on public.workflow_records, public.workflow_leases from public, anon, authenticated;
grant select on public.workflow_records, public.workflow_leases to authenticated;

create policy workflow_records_select on public.workflow_records
  for select to authenticated
  using (private.discussion_actor(team_id) is not null);

create policy workflow_leases_select on public.workflow_leases
  for select to authenticated
  using (private.discussion_actor(team_id) is not null);

-- Atomic read/probe, lease renewal, and CAS write matching internal/railmark/workflow_record.go.
-- Lease TTL is 90 seconds (server clock) to bound stale lock windows across cloud clients.
create or replace function public.workflow_record_command(
  p_team_id bigint,
  p_key text,
  p_expected bigint,
  p_body text,
  p_owner text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_body text := coalesce(p_body, '');
  v_owner text := coalesce(p_owner, '');
  v_expected bigint := coalesce(p_expected, 0);
  v_req_id bigint;
  v_req public.requirements;
  v_json jsonb;
  v_revision bigint;
  v_out_body text;
  v_locked boolean := false;
  v_holder text;
  v_job_id text;
  v_job_status text;
  v_rows integer;
begin
  if auth.uid() is null
    or not private.is_team_member(p_team_id)
    or not exists (
      select 1 from public.team_actors a
      where a.team_id = p_team_id
        and a.user_id = auth.uid()
        and a.kind = 'human'
        and a.enabled
    )
  then
    raise exception '非团队成员或权限已撤销' using errcode = '42501';
  end if;

  if p_key ~ '^req:[1-9][0-9]*$' then
    begin
      v_req_id := substring(p_key from 5)::bigint;
    exception when numeric_value_out_of_range then
      raise exception '无效需求编号';
    end;
    select * into v_req from public.requirements where team_id = p_team_id and id = v_req_id;
    if not found then
      raise exception '需求不存在或不属于当前团队';
    end if;
  elsif p_key like 'line:%' and char_length(p_key) between 6 and 1024 then
    v_req_id := null;
  else
    raise exception '无效编排配置';
  end if;

  -- Read or lightweight probe (p_expected < 0 omits body). Allowed on canceled/released items.
  if v_body = '' and v_owner = '' then
    select r.revision,
           case when v_expected < 0 then '' else r.body end,
           coalesce(l.expires_at > now(), false)
      into v_revision, v_out_body, v_locked
      from public.workflow_records r
      left join public.workflow_leases l
        on l.team_id = r.team_id and l.record_key = r.record_key
     where r.team_id = p_team_id and r.record_key = p_key;

    if not found then
      return jsonb_build_object('locked', false, 'revision', 0, 'body', '');
    end if;
    return jsonb_build_object('locked', v_locked, 'revision', v_revision, 'body', v_out_body);
  end if;

  -- Serialize mutating calls against concurrent departure or version release.
  perform 1 from public.teams where id = p_team_id for share;
  if not private.is_team_member(p_team_id)
    or not exists (
      select 1 from public.team_actors a
      where a.team_id = p_team_id
        and a.user_id = auth.uid()
        and a.kind = 'human'
        and a.enabled
    )
  then
    raise exception '非团队成员或权限已撤销' using errcode = '42501';
  end if;

  if v_req_id is not null then
    select * into v_req from public.requirements where team_id = p_team_id and id = v_req_id for share;
    if not found then
      raise exception '需求不存在或不属于当前团队';
    end if;
    if v_req.state = 'canceled'
      or (v_req.parent_id is not null and exists (
        select 1 from public.requirements p
        where p.team_id = p_team_id and p.id = v_req.parent_id and p.state = 'canceled'
      ))
    then
      raise exception '需求已取消，无法修改编排记录';
    end if;
    if v_req.version_id is not null then
      perform private.check_open(p_team_id, v_req.version_id);
    end if;
  end if;

  -- Lease renewal.
  if v_body = '' and v_owner <> '' then
    if char_length(v_owner) > 128 then
      raise exception '任务执行权无效';
    end if;
    update public.workflow_leases
       set expires_at = now() + interval '90 seconds'
     where team_id = p_team_id
       and record_key = p_key
       and owner = v_owner
       and expires_at > now();
    get diagnostics v_rows = row_count;
    if v_rows <> 1 then
      raise exception '任务执行权已过期，请重新打开需求';
    end if;
    return jsonb_build_object('locked', true, 'revision', 0, 'body', '');
  end if;

  -- CAS write.
  if v_expected < 0 or octet_length(v_body) > 4194304 or left(v_body, 1) <> '{' then
    raise exception '编排记录无效或超过 4 MiB';
  end if;
  begin
    v_json := v_body::jsonb;
  exception when invalid_text_representation then
    raise exception '编排记录无效或超过 4 MiB';
  end;
  if jsonb_typeof(v_json) <> 'object' then
    raise exception '编排记录无效或超过 4 MiB';
  end if;

  if v_expected = 0 then
    insert into public.workflow_records(team_id, record_key, requirement_id, revision, body, updated_at)
    values (p_team_id, p_key, v_req_id, 1, v_body, now())
    on conflict (team_id, record_key) do nothing;
  else
    update public.workflow_records
       set body = v_body,
           revision = revision + 1,
           updated_at = now()
     where team_id = p_team_id
       and record_key = p_key
       and revision = v_expected;
  end if;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception '其他窗口已修改编排，请重新打开需求';
  end if;

  select owner into v_holder
    from public.workflow_leases
   where team_id = p_team_id
     and record_key = p_key
     and expires_at > now()
   for update;

  if v_holder is not null and v_holder <> v_owner then
    raise exception '其他窗口正在执行此任务';
  end if;

  if v_owner <> '' then
    if char_length(v_owner) > 128 then
      raise exception '任务执行权无效';
    end if;
    v_job_id := coalesce(v_json -> 'job' ->> 'id', '');
    v_job_status := coalesce(v_json -> 'job' ->> 'status', '');

    if v_job_status = 'queued' and v_holder is null and v_job_id = v_owner then
      insert into public.workflow_leases(team_id, record_key, owner, expires_at)
      values (p_team_id, p_key, v_owner, now() + interval '90 seconds')
      on conflict (team_id, record_key)
      do update set owner = excluded.owner, expires_at = excluded.expires_at;
      v_locked := true;
    elsif v_holder is distinct from v_owner or (v_job_id <> '' and v_job_id <> v_owner) then
      raise exception '任务执行权已过期，请重新打开需求';
    elsif v_job_status = 'running' and v_job_id = v_owner then
      update public.workflow_leases
         set expires_at = now() + interval '90 seconds'
       where team_id = p_team_id and record_key = p_key;
      v_locked := true;
    elsif v_job_status = '' or v_job_status = 'interrupted' then
      delete from public.workflow_leases
       where team_id = p_team_id and record_key = p_key;
      v_locked := false;
    else
      raise exception '任务状态无效';
    end if;
  end if;

  return jsonb_build_object('locked', v_locked, 'revision', v_expected + 1, 'body', '');
end;
$$;

revoke all on function public.workflow_record_command(bigint, text, bigint, text, text) from public, anon;
grant execute on function public.workflow_record_command(bigint, text, bigint, text, text) to authenticated;
