-- Historical user input is evidence for people only. No join, FK or trigger
-- links this archive to an active instance or grants receipt eligibility.
create table private.workflow_archives (
 id bigint generated always as identity primary key,
 team_id bigint not null, requirement_id bigint not null, record_key text not null,
 imported_by uuid not null, imported_at timestamptz not null default clock_timestamp(),
 content_hash text not null, body text not null,
 unique(team_id,record_key,content_hash),
 foreign key(team_id,requirement_id) references public.requirements(team_id,id) on delete cascade
);
alter table private.workflow_archives enable row level security;
-- Only already-deployed, potentially unsafe records go here, byte-for-byte.
-- No client can read, publish, or submit a body to this quarantine.
create table private.workflow_quarantined_history (
 team_id bigint not null, record_key text not null, revision bigint not null, body text not null,
 primary key(team_id,record_key,revision),
 foreign key(team_id,record_key) references public.workflow_records(team_id,record_key) on delete cascade
);
alter table private.workflow_quarantined_history enable row level security;
revoke all on private.workflow_archives,private.workflow_quarantined_history from public,anon,authenticated;

create function public.workflow_history_import(p_team_id bigint,p_key text,p_body text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare acc record; doc jsonb; fingerprint text; row private.workflow_archives;
begin
 select * into acc from private.workflow_resolve_access(p_team_id,p_key,true);
 if acc.o_req_id is null then raise exception '[INVALID_KEY] 只支持需求档案'; end if;
 doc:=private.workflow_validate_body(p_team_id,p_key,acc.o_req_id,p_body);
 if doc ? 'job' or (not doc ? 'run' and coalesce(doc->'previous','[]')='[]') or doc->'run' ? 'runId'
    or exists(select 1 from jsonb_array_elements(doc->'previous') x where x ? 'runId') then
   raise exception '[INVALID_ARCHIVE] 历史档案不能携带活动任务或受信运行标识'; end if;
 fingerprint:=private.workflow_hash_token(doc::text);
 insert into private.workflow_archives(team_id,record_key,requirement_id,imported_by,content_hash,body)
 values(p_team_id,p_key,acc.o_req_id,auth.uid(),fingerprint,p_body) on conflict do nothing returning * into row;
 if not found then select * into strict row from private.workflow_archives where team_id=p_team_id and record_key=p_key and content_hash=fingerprint; end if;
 return jsonb_build_object('archiveId',row.id,'importedAt',row.imported_at);
end $$;
-- Cursor pagination bounds listings; fetch one archived body by its opaque ID.
create function public.workflow_history_read(p_team_id bigint,p_key text,p_before bigint default null,p_archive_id bigint default null) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public,pg_temp as $$
declare result jsonb;
begin
 perform private.workflow_resolve_access(p_team_id,p_key,false);
 if p_archive_id is not null then
   select jsonb_build_object('archiveId',id,'importedAt',imported_at,'body',body,'trusted',false) into result
   from private.workflow_archives where team_id=p_team_id and record_key=p_key and id=p_archive_id;
   if not found then raise exception '[ARCHIVE_NOT_FOUND] 找不到历史档案'; end if; return result;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('archiveId',id,'importedAt',imported_at,'trusted',false) order by id desc),'[]') into result
 from (select id,imported_at from private.workflow_archives where team_id=p_team_id and record_key=p_key and (p_before is null or id<p_before) order by id desc limit 50) a;
 return result;
end $$;
create function public.workflow_history_restart(p_team_id bigint,p_key text,p_expected bigint,p_body text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare acc record; old public.workflow_records; doc jsonb; rows int;
begin
 select * into acc from private.workflow_resolve_access(p_team_id,p_key,true);
 if acc.o_req_id is null then raise exception '[INVALID_KEY] 只支持需求实例'; end if;
 if p_expected is null or p_expected<=0 then raise exception '[CAS_INVALID] 缺少当前修订'; end if;
 select * into old from public.workflow_records where team_id=p_team_id and record_key=p_key for update;
 if not found or old.revision<>p_expected then raise exception '[CAS_CONFLICT] 记录已修改'; end if;
 if exists(select 1 from public.workflow_leases where team_id=p_team_id and record_key=p_key and expires_at>clock_timestamp() for update) then raise exception '[LEASE_ACTIVE] 活动任务尚未结束'; end if;
 if exists(select 1 from private.workflow_instances where team_id=p_team_id and record_key=p_key) then raise exception '[ARCHIVE_NOT_LEGACY] 不能以历史接口重置受保护状态'; end if;
 doc:=private.workflow_validate_body(p_team_id,p_key,acc.o_req_id,p_body);
 if doc ?| array['job','previous','pending'] or not doc ? 'run' then raise exception '[RUN_START_INVALID] 必须从独立的新运行开始'; end if;
 insert into private.workflow_quarantined_history values(p_team_id,p_key,old.revision,old.body);
 perform private.workflow_check_protected(p_team_id,p_key,acc.o_req_id,null,doc,'draft',acc.o_actor_id,null);
 update public.workflow_records set body=p_body,schema_version=1,updated_at=clock_timestamp(),revision=revision+1
 where team_id=p_team_id and record_key=p_key and revision=p_expected;
 get diagnostics rows=row_count; if rows<>1 then raise exception '[CAS_CONFLICT] 记录已修改'; end if;
 return jsonb_build_object('revision',p_expected+1,'locked',false,'body','','serverNow',clock_timestamp());
end $$;
revoke all on function public.workflow_history_import(bigint,text,text),public.workflow_history_read(bigint,text,bigint,bigint),
 public.workflow_history_restart(bigint,text,bigint,text) from public,anon;
grant execute on function public.workflow_history_import(bigint,text,text),public.workflow_history_read(bigint,text,bigint,bigint),
 public.workflow_history_restart(bigint,text,bigint,text) to authenticated;
