-- Existing receipts remain readable for audit, but never satisfy a new run.
alter table public.workflow_trusted_receipts
  add column run_id uuid,
  add column confirm_event_id bigint,
  add column signed_source_hash text,
  add column transport_hash text,
  add column epoch integer,
  add column log_index integer;
alter table public.workflow_trusted_receipts drop constraint workflow_trusted_receipts_event_kind_check;
alter table public.workflow_trusted_receipts add check (event_kind in
 ('freeze','delivery_product','manual_delivery','verify_receipt','tester_pass','approval','review_decision','reject'));
create index workflow_receipts_run_idx on public.workflow_trusted_receipts(run_id,epoch,event_kind,id desc) where run_id is not null;
create index workflow_receipts_target_idx on public.workflow_trusted_receipts(run_id,project_id,group_name,id desc) where run_id is not null;
-- Legacy receipt_json may include unsanitized reports, and lease identifiers
-- are private. Only the projected, active-chain RPC may read receipts.
revoke all on public.workflow_trusted_receipts from public,anon,authenticated;

create function private.workflow_order_source(s jsonb) returns jsonb language sql immutable strict set search_path=pg_catalog as $$
 select case when jsonb_typeof(s->'children')='array' then jsonb_set(s,'{children}',
   coalesce((select jsonb_agg(x order by (x->>'id')::bigint) from jsonb_array_elements(s->'children') x),'[]')) end
$$;
create or replace function private.workflow_check_signoff(p_team_id bigint,p_req_id bigint,p_expected_rev integer default null,p_expected_snapshot text default null)
returns jsonb language plpgsql stable set search_path=public,pg_temp as $$
declare latest public.handoff_events; signed public.handoff_events; live jsonb; source jsonb; rev int; signer bigint; digest text;
 deny jsonb:='{"ok":false}';
begin
 select * into latest from public.handoff_events where team_id=p_team_id and requirement_id=p_req_id order by id desc limit 1;
 if not found then return deny||jsonb_build_object('errorCode','SIGNOFF_MISSING','message','缺少产品签署'); end if;
 rev:=(latest.body->>'revision')::int;
 deny:=deny||jsonb_build_object('handoffRevision',rev,'handoffStatus',latest.body->>'status');
 if latest.body->>'status' not in ('confirmed','continued') then
   return deny||jsonb_build_object('errorCode','SIGNOFF_PENDING','message','签署尚未完成'); end if;
 select * into signed from public.handoff_events where team_id=p_team_id and requirement_id=p_req_id
   and (body->>'revision')::int=rev and body->>'action'='confirm' and body->>'status'='confirmed' order by id desc limit 1;
 if not found then return deny||jsonb_build_object('errorCode','SIGNOFF_MISSING','message','缺少当前修订的确认事件'); end if;
 signer:=(signed.body->>'actorId')::bigint;
 if signer is null or signer is distinct from (signed.body->>'productActorId')::bigint or exists(
   select 1 from jsonb_array_elements(signed.body->'questions') q where (q->>'required')::boolean and
   ((q->>'needsRevision')::boolean or q->>'answerState' is distinct from 'confirmed' or trim(coalesce(q->>'answer',''))=''
      or (q->>'answerActorId')::bigint is distinct from signer)) then
   return deny||jsonb_build_object('errorCode','SIGNOFF_INVALID_QUESTIONS','message','签署人或必答项不符'); end if;
 if not exists(select 1 from public.team_actors a join public.team_members m using(team_id,user_id)
   where a.team_id=p_team_id and a.id=signer and a.kind='human' and a.enabled) then
   return deny||jsonb_build_object('errorCode','SIGNOFF_SIGNER_REVOKED','message','签署人的成员权限已失效'); end if;
 live:=private.workflow_order_source(private.split_source(p_team_id,p_req_id));
 source:=private.workflow_order_source(signed.source);
 if source is distinct from live or private.workflow_order_source(latest.source) is distinct from live then
   return deny||jsonb_build_object('errorCode','SIGNOFF_STALE','message','需求或子需求内容已变更'); end if;
 if p_expected_rev is not null and rev<>p_expected_rev then
   return deny||jsonb_build_object('errorCode','SIGNOFF_REVISION_MISMATCH','message','签署修订不符'); end if;
 if p_expected_snapshot is not null then
   begin
     if private.workflow_order_source(p_expected_snapshot::jsonb) is distinct from source then raise data_exception; end if;
   exception when data_exception then return deny||jsonb_build_object('errorCode','SNAPSHOT_MISMATCH','message','执行快照与签署内容不符'); end;
 end if;
 digest:=private.workflow_hash_token(source::text);
 return jsonb_build_object('ok',true,'handoffRevision',rev,'handoffStatus',latest.body->>'status',
   'confirmEventId',signed.id,'signerActorId',signer,'signerActorName',signed.body->>'actorName','signedAt',signed.body->>'createdAt',
   'signedSourceHash',digest,'sourceHash',digest,'snapshotHash',private.workflow_hash_token(coalesce(signed.body->>'snapshot',signed.source::text)));
end $$;
revoke all on function private.workflow_order_source(jsonb),private.workflow_check_signoff(bigint,bigint,integer,text) from public,anon,authenticated;

-- Each instance can only be opened once, including unsigned/clarification runs.
create table private.workflow_instances (
 run_id uuid primary key, team_id bigint not null, record_key text not null, targets_valid boolean not null default true,
 foreign key(team_id,record_key) references public.workflow_records(team_id,record_key) on delete cascade
);
revoke all on private.workflow_instances from public,anon,authenticated;
alter table private.workflow_instances enable row level security;
create index workflow_instance_resource_idx on private.workflow_instances(team_id,record_key) where targets_valid;

-- A standalone receipt cannot attest a state transition. Only the CAS transaction may write one.
drop function public.workflow_receipt_record(bigint,text,text,text,integer,jsonb,uuid,text);

-- Transactions can wait for a row lock past the expiry timestamp. The
-- transaction start time isn't a valid clock for the final ownership check.
alter function private.workflow_verify_lease(bigint,text,uuid,text,boolean) rename to workflow_lease_owner;
create function private.workflow_verify_lease(p_team_id bigint,p_key text,p_lease_id uuid,p_lease_token text,p_lock boolean default true)
returns public.workflow_leases language plpgsql set search_path=pg_catalog,public as $$
declare l public.workflow_leases:=private.workflow_lease_owner(p_team_id,p_key,p_lease_id,p_lease_token,p_lock);
begin
 if l.expires_at<=clock_timestamp() then raise exception '[LEASE_EXPIRED] 执行权已过期'; end if;
 return l;
end $$;
revoke all on function private.workflow_verify_lease(bigint,text,uuid,text,boolean) from public,anon,authenticated;

-- Preserve the deployed lease contract, including release-without-body, but require a locked CAS for all actions.
alter function public.workflow_lease_commit(bigint,text,bigint,text,uuid,text,text,integer) set schema private;
revoke all on function private.workflow_lease_commit(bigint,text,bigint,text,uuid,text,text,integer) from public,anon,authenticated;
create function public.workflow_lease_commit(p_team_id bigint,p_key text,p_expected bigint,p_body text,p_lease_id uuid,
 p_lease_token text,p_action text,p_ttl_seconds integer default 90) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare rev bigint;
begin
 perform private.workflow_resolve_access(p_team_id,p_key,true);
 if p_expected is null or p_expected<=0 then raise exception '[CAS_INVALID] expectedRevision 必须为正整数'; end if;
 if p_action is null then raise exception '[INVALID_ACTION] 提交动作不能为空'; end if;
 if coalesce(p_body,'')<>'' and (position(nullif(p_lease_token,'') in p_body)>0 or position(p_lease_id::text in p_body)>0) then
   raise exception '[FORBIDDEN_SECRET_FIELD] 共享内容含私有租约凭据'; end if;
 select revision into rev from public.workflow_records where team_id=p_team_id and record_key=p_key for update;
 if rev is distinct from p_expected then raise exception '[CAS_CONFLICT] 编排修订已变化'; end if;
 return private.workflow_lease_commit(p_team_id,p_key,p_expected,p_body,p_lease_id,p_lease_token,p_action,p_ttl_seconds);
end $$;
revoke all on function public.workflow_lease_commit(bigint,text,bigint,text,uuid,text,text,integer) from public,anon;
grant execute on function public.workflow_lease_commit(bigint,text,bigint,text,uuid,text,text,integer) to authenticated;
