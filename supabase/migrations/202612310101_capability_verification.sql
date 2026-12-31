-- Optional, append-only, independently verified evidence. Neither the browser
-- nor a Bot may configure its own expectations or publish a verdict. Only the
-- trusted deployment owner can enroll rules and ingest verified results.
create table private.capability_assertions (
  id bigint generated always as identity primary key,
  freeze_id bigint not null references public.workflow_trusted_receipts(id) on delete cascade,
  tag text not null check (tag ~ '^AC[1-9][0-9]{0,5}(V[1-9][0-9]{0,5})?$'),
  assertion_id text not null check (assertion_id ~ '^[a-z][a-z0-9-]{0,63}$'),
  assertion_revision integer not null check (assertion_revision > 0),
  verifier_id text not null check (verifier_id ~ '^[a-z][a-z0-9-]{0,63}$'),
  verifier_revision integer not null check (verifier_revision > 0),
  environment text not null check (environment ~ '^[a-z][a-z0-9-]{0,63}$'),
  unique(freeze_id,tag,assertion_id)
);

create table private.capability_verdicts (
  receipt_id text primary key check(receipt_id ~ '^[0-9a-f]{64}$'),
  rule_id bigint not null references private.capability_assertions(id) on delete cascade,
  build_digest text not null check(build_digest ~ '^[0-9a-f]{64}$'),
  check_ids bigint[] not null check (cardinality(check_ids) > 0),
  outcome text not null check(outcome in ('passed','failed','inconclusive')),
  observed_at timestamptz not null,
  expires_at timestamptz not null check(expires_at > observed_at)
);

create index capability_verdicts_rule on private.capability_verdicts(rule_id);
alter table private.capability_assertions enable row level security;
alter table private.capability_verdicts enable row level security;
revoke all on private.capability_assertions,private.capability_verdicts from public,anon,authenticated,service_role;
create trigger immutable_capability_assertion before update on private.capability_assertions
  for each row execute function private.workflow_receipt_immutable();
create trigger immutable_capability_verdict before update on private.capability_verdicts
  for each row execute function private.workflow_receipt_immutable();

-- Return exactly the latest check per current delivery, in canonical order.
-- A changed branch, artifact, newer edit or missing repo invalidates the set.
create function private.capability_checks(f public.workflow_trusted_receipts, ep integer)
returns bigint[] language sql stable set search_path=pg_catalog as $$
  select case when count(*)=count(v.id) and count(distinct (v.step_id,v.round))=1
    then array_agg(v.id order by v.id) end
  from public.deliveries d
  left join lateral (
    select r.id,r.step_id,r.round from public.workflow_trusted_receipts r
    where r.team_id=f.team_id and r.record_key=f.record_key and r.requirement_id=f.requirement_id
      and r.run_id=f.run_id and r.epoch=ep and r.id>f.id and r.event_kind='verify_receipt'
      and r.confirm_event_id=f.confirm_event_id and r.signed_source_hash=f.signed_source_hash
      and r.transport_hash=f.transport_hash and r.handoff_revision=f.handoff_revision
      and r.project_id=d.project_id and r.group_name=d.group_name and r.branch=d.branch
      and r.lease_id is not null and r.digest ~ '^[0-9a-f]{64}$'
      and r.artifact ~ '^[0-9]{8}-[0-9]+$' and r.base_commit ~ '^([0-9a-f]{40}|[0-9a-f]{64})$'
      and (r.artifact,r.digest,r.base_commit) = (select a.artifact,a.digest,a.base_commit
        from public.workflow_trusted_receipts a
        where a.team_id=f.team_id and a.record_key=f.record_key and a.run_id=f.run_id and a.epoch=ep
          and a.event_kind='delivery_product' and a.project_id=d.project_id and a.group_name=d.group_name
          and a.branch=d.branch order by a.id desc limit 1)
    order by r.id desc limit 1
  ) v on true
  where d.team_id=f.team_id and d.requirement_id=f.requirement_id
$$;

create function private.validate_capability_verdict()
returns trigger language plpgsql set search_path=pg_catalog as $$
declare f public.workflow_trusted_receipts; w public.workflow_records; ep integer; sid text;
begin
  select r.* into strict f from public.workflow_trusted_receipts r
    join private.capability_assertions a on a.freeze_id=r.id
    where a.id=new.rule_id and r.event_kind='freeze';
  select * into strict w from public.workflow_records where team_id=f.team_id and record_key=f.record_key for update;
  select count(*) into ep from jsonb_array_elements(w.body::jsonb#>'{run,log}') e where e->>'kind' in ('freeze','reject');
  select s->>'id' into strict sid from jsonb_array_elements(w.body::jsonb#>'{run,plan,steps}') s where s->>'slot'='tester';
  if w.body::jsonb#>>'{run,runId}' is distinct from f.run_id::text
    or w.lease_id is null or w.lease_expires_at is null or w.lease_expires_at<=clock_timestamp()
    or new.observed_at>clock_timestamp() or new.expires_at<=clock_timestamp()
    or not isfinite(new.observed_at) or not isfinite(new.expires_at)
    or new.check_ids is distinct from private.capability_checks(f,ep)
    or exists(select from public.workflow_trusted_receipts r where r.id=any(new.check_ids) and
      (r.step_id is distinct from sid or r.lease_id is distinct from w.lease_id
       or r.user_id is distinct from w.lease_user_id or r.actor_id is distinct from w.lease_actor_id
       or r.recorded_at>new.observed_at or r.status is distinct from 'passed'))
    or exists(select from private.capability_verdicts v join private.capability_assertions a on a.id=v.rule_id
      where a.freeze_id=f.id and v.check_ids=new.check_ids and v.build_digest<>new.build_digest)
  then raise exception '[CAPABILITY_UNVERIFIED] 独立验证与当前交付、租约或构建不匹配'; end if;
  return new;
end$$;
create trigger validate_capability_verdict before insert on private.capability_verdicts
  for each row execute function private.validate_capability_verdict();

-- A failure remains binding even if a caller retries the same products with
-- different receipt IDs or a fresh lease. No raw observations cross the API.
create function private.capability_summary(f public.workflow_trusted_receipts, ep integer)
returns jsonb language plpgsql stable set search_path=pg_catalog as $$
declare ids bigint[]; result jsonb;
begin
  if not exists(select from private.capability_assertions where freeze_id=f.id) then return '[]'; end if;
  ids:=private.capability_checks(f,ep);
  select jsonb_agg(jsonb_build_object('tag',tag,'status',state,'checks',coalesce(ids,'{}')) order by tag) into result
  from (
    select a.tag, case
      when bool_or(exists(
        select from private.capability_verdicts v where v.rule_id=a.id and v.outcome='failed'
          and not exists(
            (select project_id,group_name,branch,digest from public.workflow_trusted_receipts where id=any(ids))
            except
            (select project_id,group_name,branch,digest from public.workflow_trusted_receipts where id=any(v.check_ids))
          ))) then 'failed'
      when ids is not null and bool_and(exists(
        select from private.capability_verdicts v where v.rule_id=a.id and v.outcome='passed'
          and v.check_ids=ids and v.expires_at>statement_timestamp())) then 'passed'
      else 'inconclusive' end state
    from private.capability_assertions a where a.freeze_id=f.id group by a.tag
  ) agg;
  return result;
end$$;

create function private.capability_gate()
returns trigger language plpgsql set search_path=pg_catalog as $$
declare f public.workflow_trusted_receipts; items jsonb;
begin
  select * into f from public.workflow_trusted_receipts r where r.team_id=new.team_id
    and r.record_key=new.record_key and r.run_id=new.run_id and r.event_kind='freeze' order by id desc limit 1;
  if not found then return new; end if;
  items:=private.capability_summary(f,new.epoch);
  if items='[]' then return new; end if;
  if new.confirm_event_id is distinct from f.confirm_event_id or new.signed_source_hash is distinct from f.signed_source_hash
    or new.transport_hash is distinct from f.transport_hash or new.handoff_revision is distinct from f.handoff_revision
    or exists(select from jsonb_array_elements(items) x where x->>'status'<>'passed')
    or (new.event_kind='tester_pass' and exists(select from public.workflow_trusted_receipts r
      where r.id=any(private.capability_checks(f,new.epoch)) and (r.step_id<>new.step_id or r.round<>new.round)))
  then raise exception '[CAPABILITY_UNVERIFIED] 当前交付缺少有效的独立验证回执'; end if;
  return new;
end$$;
create trigger capability_acceptance before insert on public.workflow_trusted_receipts
  for each row when (new.event_kind in ('tester_pass','review_decision') and new.run_id is not null)
  execute function private.capability_gate();

-- Preserve the existing membership, signoff and run validation. Expose only
-- the per-tag status plus references to already visible workflow check IDs.
alter function public.workflow_current_receipts(bigint,text) set schema private;
revoke all on function private.workflow_current_receipts(bigint,text) from public,anon,authenticated,service_role;
create function public.workflow_current_receipts(p_team_id bigint,p_key text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog, public, pg_temp as $$
declare items jsonb; f public.workflow_trusted_receipts; run jsonb; ep integer;
begin
  items:=private.workflow_current_receipts(p_team_id,p_key);
  if items='[]' then return items; end if;
  select body::jsonb->'run' into run from public.workflow_records where team_id=p_team_id and record_key=p_key;
  select * into f from public.workflow_trusted_receipts where id=(
    select max((x->>'id')::bigint) from jsonb_array_elements(items) x where x->>'eventKind'='freeze');
  if not found then return items; end if;
  select count(*) into ep from jsonb_array_elements(run->'log') e where e->>'kind' in ('freeze','reject');
  return (select jsonb_agg(case when x->>'id'=f.id::text then x||jsonb_build_object(
      'capabilityChecks',private.capability_summary(f,ep),'deliverySession',coalesce(run->>'collabSessionId',run->>'runId'))
    else x end order by n) from jsonb_array_elements(items) with ordinality a(x,n));
end$$;
revoke all on function public.workflow_current_receipts(bigint,text) from public,anon;
grant execute on function public.workflow_current_receipts(bigint,text) to authenticated;
revoke all on function private.capability_checks(public.workflow_trusted_receipts,integer),
  private.validate_capability_verdict(),private.capability_summary(public.workflow_trusted_receipts,integer),
  private.capability_gate() from public,anon,authenticated,service_role;

-- A collaboration can publish its report separately from a workflow pass.
-- Recheck the linked workflow at the point of publication and advancement.
create function private.require_capability_completion(t bigint, req bigint, session_id text)
returns void language plpgsql set search_path=pg_catalog as $$
declare f public.workflow_trusted_receipts; run jsonb; ep integer; signed jsonb;
begin
  if not exists(select from private.capability_assertions a join public.workflow_trusted_receipts r
      on a.freeze_id=r.id where r.team_id=t and r.requirement_id=req) then return; end if;
  select body::jsonb->'run' into run from public.workflow_records
    where team_id=t and record_key='req:'||req for share;
  if session_id is distinct from coalesce(run->>'collabSessionId',run->>'runId') then return; end if;
  select * into f from public.workflow_trusted_receipts r
    where r.team_id=t and r.requirement_id=req and r.run_id::text=run->>'runId'
      and r.event_kind='freeze' order by id desc limit 1;
  if not found or not exists(select from private.capability_assertions where freeze_id=f.id) then return; end if;
  signed:=private.workflow_check_signoff(t,req,f.handoff_revision,run->>'snapshot');
  select count(*) into ep from jsonb_array_elements(run->'log') e where e->>'kind' in ('freeze','reject');
  if signed->>'ok' is distinct from 'true' or signed->>'confirmEventId' is distinct from f.confirm_event_id::text
    or signed->>'signedSourceHash' is distinct from f.signed_source_hash
    or private.workflow_hash(run->>'snapshot') is distinct from f.transport_hash
    or exists(select from jsonb_array_elements(private.capability_summary(f,ep)) item where item->>'status'<>'passed')
  then raise exception '[CAPABILITY_UNVERIFIED] 独立验收依据不足，请核对后再推进'; end if;
end$$;

create function private.capability_session_guard()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare idx integer:=(old.snapshot->>'stageIndex')::integer;
begin
  if (new.snapshot->>'status'='completed' and old.snapshot->>'status' is distinct from 'completed')
    or (old.snapshot->'stages'->idx->>'slot'='tester' and (
      (new.snapshot->>'stageIndex')::integer>idx or exists(
        select from jsonb_array_elements(new.snapshot->'messages') with ordinality a(m,n)
        where n>jsonb_array_length(old.snapshot->'messages') and m->>'type'='summary'
          and m->>'stageIndex'=idx::text and not m ?| array['consultationId','commentIndex','intervention'])))
  then perform private.require_capability_completion(old.team_id,old.requirement_id,old.id); end if;
  return new;
end$$;
revoke all on function private.require_capability_completion(bigint,bigint,text),private.capability_session_guard()
  from public,anon,authenticated,service_role;
create trigger capability_session_guard before update of snapshot on public.collab_sessions
  for each row execute function private.capability_session_guard();
