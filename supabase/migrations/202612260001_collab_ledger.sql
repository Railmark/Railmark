alter table public.team_actors drop constraint if exists team_actors_bot_engine_check;
alter table public.team_actors add constraint team_actors_bot_engine_check
  check (bot_engine in ('', 'codex', 'claude', 'opencode', 'gemini', 'antigravity', 'cursor', 'grok', 'custom', 'pi'));

create table public.collab_sessions (
  team_id bigint not null,
  id text not null,
  requirement_id bigint not null,
  revision bigint not null check (revision > 0),
  snapshot jsonb not null,
  lease_actor bigint,
  lease_expires timestamptz,
  primary key (team_id,id),
  foreign key (team_id,requirement_id) references public.requirements(team_id,id) on delete cascade
);
create index collab_requirement on public.collab_sessions(team_id,requirement_id);
create table private.collab_leases (
  team_id bigint not null, id text not null, token_hash text not null,
  primary key(team_id,id),
  foreign key(team_id,id) references public.collab_sessions(team_id,id) on delete cascade
);
create table public.collab_milestones (
  team_id bigint not null, id text not null, revision bigint not null,
  seq bigint generated always as identity primary key,
  actor_id bigint not null, type text not null,
  payload jsonb not null, created_at timestamptz not null default clock_timestamp(),
  foreign key(team_id,id) references public.collab_sessions(team_id,id) on delete cascade
);
create index collab_milestone_session on public.collab_milestones(team_id,id,seq);
alter table public.collab_sessions enable row level security;
alter table public.collab_milestones enable row level security;
revoke all on public.collab_sessions, public.collab_milestones, private.collab_leases from public, authenticated, anon;
grant select on public.collab_sessions, public.collab_milestones to authenticated;
create policy collab_read on public.collab_sessions for select to authenticated using (private.discussion_actor(team_id) is not null);
create policy collab_events on public.collab_milestones for select to authenticated using (private.discussion_actor(team_id) is not null);
do $$begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    alter publication supabase_realtime add table public.collab_sessions;
  end if;
end$$;

create function private.collab_guard(t bigint, actor bigint, old jsonb, body jsonb, leased boolean)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  key text; item jsonb; i int; gate jsonb := old->'gate'; decision jsonb := body->'override';
  req bigint := (body->>'requirementId')::bigint;
begin
  if jsonb_typeof(body) is distinct from 'object' or octet_length(body::text)>4194304
     or body - array['id','requirementId','requirementKey','name','workflowId','stages','stageIndex','status',
       'gate','messages','docs','comments','assets','updatedAt','revision','runId','override'] <> '{}'
     or coalesce(btrim(body->>'name'),'')='' or coalesce(body->>'status','') not in ('running','blocked','completed','failed')
     or jsonb_typeof(body->'stages') is distinct from 'array' or coalesce((body->>'stageIndex')::int,-1)<0
     or (body->>'stageIndex')::int >= jsonb_array_length(body->'stages')
     or (body->>'status'='blocked') <> (body ? 'gate') then
    raise exception '[INVALID_SESSION] 协作会话结构无效';
  end if;
  perform private.workflow_scan_safe(body);
  if body::text ~* $re$("((thinking|reasoning|source|sourcecode|delta|toolcalls|diffpreview|credentials|secret|token|local_only|events|raw|payload|visibility))"\s*:|local_only|thinking\.delta|stream\.delta|tool\.(start|update|end)|\x60\x60\x60|~~~|data:|sb_secret_|xai-|ya29\.|npm_|hf_|pypi-|(?:secret|password|token|cookie|api[-_ ]?key|client[-_ ]?secret|pwd|口令|凭据|密码|密钥)["']?\s*[:=：]|(?:^|\\n|")\s*(?:import|export|package|func|function|class|let|const|var|def|#include)\s+[a-zA-Z_$])$re$ then
    raise exception '[FORBIDDEN_CONTENT] 协作内容含本机明细、源码或凭据';
  end if;
  foreach key in array array['messages','docs','comments','assets'] loop
    if jsonb_typeof(body->key) is distinct from 'array' then raise exception '[INVALID_SESSION] 协作历史结构无效'; end if;
    if exists(select 1 from jsonb_array_elements(old->key) with ordinality e(v,n)
      where v is distinct from (body->key)->(n::int-1)) then
      raise exception '[HISTORY_CHANGED] 协作历史不可覆盖';
    end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(body->'stages') s where s - array['title','slot','actorId'] <> '{}')
    or exists(select 1 from jsonb_array_elements(body->'messages') m where m - array[
      'id','type','actorId','text','createdAt','options','unverifiedItems','docId','stageIndex','canceled','returnTo','commentIndex','contractApproval','reviewedDocId','retestBasis'] <> '{}')
    or exists(select 1 from jsonb_array_elements(body->'comments') c where c - array[
      'docId','anchor','text','actorId','createdAt'] <> '{}')
    or exists(select 1 from jsonb_array_elements(body->'assets') a where a - array['name','kind','url'] <> '{}')
    or exists(select 1 from jsonb_array_elements(body->'docs') d where d - array[
      'id','kind','version','title','summary','markdown','actorId','createdAt','baseline','acceptance','sourceAcceptanceHash','requirementDocId','planDocId','requirementRevision','retestRequired'] <> '{}')
    or exists(select 1 from jsonb_array_elements(body->'docs') d, jsonb_array_elements(d->'baseline') b
      where b - array['text','origin','revisedBy'] <> '{}')
    or (body->'gate') - array['id','kind','ownerActorId','reason','contract','verification'] <> '{}'
    or decision - array['actorId','reason','gateId'] <> '{}' then
    raise exception '[FORBIDDEN_CONTENT] 协作内容包含未授权字段';
  end if;
  if exists(select 1 from jsonb_array_elements(body->'docs') d where jsonb_typeof(d->'markdown') is distinct from 'string')
     or exists(select 1 from jsonb_array_elements(body->'messages') m where jsonb_typeof(m->'text') is distinct from 'string')
     or exists(select 1 from jsonb_array_elements(body->'assets') a where coalesce(a->>'url','') !~ '^https://') then
    raise exception '[FORBIDDEN_CONTENT] 仅可共享纯文本和 HTTPS 资料链接';
  end if;
  if old is null then
    if body->>'status'<>'running' or body ? 'override' or body->>'stageIndex'<>'0' or jsonb_array_length(body->'docs')<>0
      or jsonb_array_length(body->'messages')<>0 or jsonb_array_length(body->'comments')<>0 then
      raise exception '[INVALID_SESSION] 协作初始状态无效';
    end if;
  elsif (body->>'stageIndex')::int>(old->>'stageIndex')::int+1
    or (body->>'status'='completed' and (body->>'stageIndex')::int<>jsonb_array_length(body->'stages')-1) then
    raise exception '[INVALID_SESSION] 不可跳过前置节点';
  elsif gate is not null and gate=body->'gate' and body->'stageIndex' is distinct from old->'stageIndex' then
    raise exception '[GATE_LOCKED] 决策门未解除，不可变更当前阶段';
  elsif old->'stages' is distinct from body->'stages' or old->'workflowId' is distinct from body->'workflowId' then
    raise exception '[INVALID_SESSION] 编排配置已冻结';
  elsif not leased and (body - array['revision','name','updatedAt','comments','messages']) is distinct from
       (old - array['revision','name','updatedAt','comments','messages']) then
    raise exception '[LEASE_REQUIRED] 需要执行租约';
  end if;
  if body->>'status'='completed' and old->>'status'<>'completed' and
    exists(select 1 from jsonb_array_elements(body->'stages') s where s->>'slot'='tester') then
    select v into item from jsonb_array_elements(body->'docs') with ordinality d(v,n)
      where v->>'kind'='report' order by n desc limit 1;
    if not private.collab_report_current(body,item)
      then raise exception '[STALE_REPORT] 验收依据已变化，请重新测试'; end if;
  end if;
  if gate is not null and gate=body->'gate' and gate->>'ownerActorId' is distinct from actor::text
    and (old->'runId' is distinct from body->'runId' or old->'docs' is distinct from body->'docs') then
    raise exception '[GATE_DENIED] 请由当前责任人发起修订' using errcode='42501';
  end if;
  if gate is distinct from body->'gate' or old->'override' is distinct from decision then
    if decision is distinct from old->'override' then
      if gate->>'kind' is distinct from 'redteam' or body ? 'gate'
        or (body->>'stageIndex')::int<>(old->>'stageIndex')::int+1 or decision->>'gateId' is distinct from gate->>'id'
        or decision->>'actorId' is distinct from actor::text or coalesce(btrim(decision->>'reason'),'')=''
        or not (private.is_team_admin(t) or exists(select 1 from public.requirements where team_id=t and id=req and product_actor_id=actor)) then
        raise exception '[OVERRIDE_DENIED] 仅管理员或产品确认人可裁定放行' using errcode='42501';
      end if;
    elsif gate is not null and gate->>'ownerActorId' is distinct from actor::text then
      raise exception '[GATE_DENIED] 仅指定责任人可拍板' using errcode='42501';
    elsif gate->>'kind'='redteam' and (body->>'stageIndex')::int>(old->>'stageIndex')::int then
      raise exception '[REDTEAM_LOCKED] 红队审核未通过';
    end if;
  end if;
  if body ? 'gate' and (coalesce(body#>>'{gate,kind}','') not in ('question','redteam','acceptance')
    or coalesce(body#>>'{gate,id}','')='' or not exists(select 1 from public.team_actors
       where team_id=t and id=(body#>>'{gate,ownerActorId}')::bigint and kind='human' and enabled)) then
    raise exception '[INVALID_GATE] 决策门责任人无效';
  end if;
  for item in select value from jsonb_array_elements(body->'stages') loop
    if not exists(select 1 from public.team_actors where team_id=t and id=(item->>'actorId')::bigint) then
      raise exception '[INVALID_ACTOR] 阶段成员不属于当前团队';
    end if;
  end loop;
  for i in coalesce(jsonb_array_length(old->'messages'),0)..jsonb_array_length(body->'messages')-1 loop
    item := body->'messages'->i;
    if coalesce(item->>'type','') not in ('human','plan','summary','failed','question')
       or coalesce(item->>'id','')='' or coalesce((item->>'stageIndex')::int,-1)<0
       or (item->>'stageIndex')::int >= jsonb_array_length(body->'stages')
       or (item->>'type'<>'human' and item->>'actorId' is distinct from body->'stages'->((item->>'stageIndex')::int)->>'actorId'
         and (item->>'type'<>'question' or item->>'actorId' is distinct from actor::text))
       or (item ? 'commentIndex' and (item->>'type' not in ('plan','failed','summary') or coalesce((item->>'commentIndex')::int,-1)<0
          or (item->>'commentIndex')::int>=jsonb_array_length(body->'comments')))
       or (item ? 'returnTo' and (item->>'type'<>'human' or item->>'returnTo' is distinct from body->>'stageIndex'
          or (item->>'returnTo')::int>(old->>'stageIndex')::int))
       or (item ? 'contractApproval' and (item->>'type'<>'human' or not leased or body ? 'gate'
          or gate->>'ownerActorId' is distinct from actor::text or gate->>'kind' is distinct from 'question'
          or gate->>'contract' is distinct from item->>'contractApproval'
          or item->>'stageIndex' is distinct from old->>'stageIndex' or coalesce(item->>'contractApproval','') not in ('shared','delivery')
          or old->'stages'->((old->>'stageIndex')::int)->>'slot' is distinct from
            (case when item->>'contractApproval'='shared' then 'contract' else 'coder' end)))
       or (item->>'type'='human' and item->>'actorId' is distinct from actor::text)
       or (item->>'type'<>'human' and not leased)
       or (item->>'type'='summary' and jsonb_typeof(item->'unverifiedItems') is distinct from 'array') then
      raise exception '[INVALID_MESSAGE] 协作消息无效';
    end if;
  end loop;
  for i in coalesce(jsonb_array_length(old->'docs'),0)..jsonb_array_length(body->'docs')-1 loop
    item := body->'docs'->i;
    if coalesce(item->>'kind','') not in ('requirement','plan','report') or coalesce(item->>'id','')=''
       or coalesce(item->>'markdown','')='' or coalesce(item->>'actorId','')=''
       or (item->>'actorId' is distinct from body->'stages'->((old->>'stageIndex')::int)->>'actorId' and (
          ((body->'stageIndex' is distinct from old->'stageIndex' or body->'gate' is distinct from gate)
            and not private.collab_revisiting(old,body,actor))
          or not exists(select 1 from jsonb_array_elements(old->'docs') d where d->>'kind'=item->>'kind')
          or not exists(select 1 from jsonb_array_elements(body->'messages') with ordinality m(v,n)
            where n>jsonb_array_length(old->'messages') and v->>'type'='summary' and v->>'docId'=item->>'id'
              and v->>'actorId'=item->>'actorId' and (v->>'stageIndex')::int<(old->>'stageIndex')::int)))
       or (item->>'kind'='report' and position('未核对项' in item->>'markdown')=0)
       or item->>'version' is distinct from
       (select count(*)::text from jsonb_array_elements(body->'docs') with ordinality d(v,n)
        where n<=i+1 and v->>'kind'=item->>'kind') then
      raise exception '[INVALID_DOC] 文档版本无效';
    end if;
  end loop;
  perform private.collab_check_basis(old,body);
  for i in coalesce(jsonb_array_length(old->'comments'),0)..jsonb_array_length(body->'comments')-1 loop
    item := body->'comments'->i;
    if item->>'actorId' is distinct from actor::text or not exists(select 1 from jsonb_array_elements(body->'docs') d
      where d->>'id'=item->>'docId') then raise exception '[INVALID_COMMENT] 批注身份或文档无效'; end if;
  end loop;
end$$;
revoke all on function private.collab_guard(bigint,bigint,jsonb,jsonb,boolean) from public,anon,authenticated;

create function private.collab_events(t bigint, actor bigint, old jsonb, body jsonb, rev bigint)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare session_id text := body->>'id';
begin
  if body ? 'runId' and body->'runId' is distinct from old->'runId' then
    insert into collab_milestones(team_id,id,revision,actor_id,type,payload)
    values(t,session_id,rev,actor,'run.started',jsonb_build_object('runId',body->'runId','stage',body->'messages'->-1->'stageIndex'));
  end if;
  if old->'gate' is distinct from body->'gate' then
    if old ? 'gate' then
      insert into collab_milestones(team_id,id,revision,actor_id,type,payload)
      values(t,session_id,rev,actor,'gate.unlocked',old->'gate' || jsonb_build_object('decidedBy',actor,'override',body->'override'));
    end if;
    if body ? 'gate' then
      insert into collab_milestones(team_id,id,revision,actor_id,type,payload)
      values(t,session_id,rev,actor,'gate.locked',body->'gate');
    end if;
  end if;
  insert into collab_milestones(team_id,id,revision,actor_id,type,payload)
  select t,session_id,rev,actor,'milestone.'||(v->>'type'),v
    from jsonb_array_elements(body->'messages') with ordinality e(v,n)
    where n>coalesce(jsonb_array_length(old->'messages'),0) and v->>'type' in ('plan','question','summary');
  insert into collab_milestones(team_id,id,revision,actor_id,type,payload)
  select t,session_id,rev,actor,'doc.published',v from jsonb_array_elements(body->'docs') with ordinality e(v,n)
    where n>coalesce(jsonb_array_length(old->'docs'),0);
  insert into collab_milestones(team_id,id,revision,actor_id,type,payload)
  select t,session_id,rev,actor,case when v->>'type'='summary' then 'run.completed'
    when v->>'canceled'='true' then 'run.canceled' else 'run.failed' end,
    jsonb_build_object('runId',body->'runId','stage',v->'stageIndex','reason',v->'text')
    from jsonb_array_elements(body->'messages') with ordinality e(v,n)
    where n>coalesce(jsonb_array_length(old->'messages'),0) and v->>'type' in ('summary','failed');
end$$;
revoke all on function private.collab_events(bigint,bigint,jsonb,jsonb,bigint) from public,anon,authenticated;

create function public.collab_ledger(p_team bigint,p_actor bigint,p_action text,p_id text,p_expected bigint,p_snapshot jsonb,p_token text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
  row public.collab_sessions;
  live boolean; holder text; secret text;
  req bigint; actor bigint := private.discussion_actor(p_team);
begin
  if actor is null or actor is distinct from p_actor then raise exception '[PERMISSION_DENIED] 非团队成员' using errcode='42501'; end if;
  if p_action='list' then
    return coalesce((select jsonb_agg(s.snapshot || jsonb_build_object('revision',s.revision) ||
      case when s.lease_expires>clock_timestamp() then jsonb_build_object('lease',jsonb_build_object(
        'owner',a.display_name,'stage',s.snapshot->'stages'->((s.snapshot->>'stageIndex')::int)->>'title',
        'expiresAt',s.lease_expires)) else '{}'::jsonb end)
      from collab_sessions s left join team_actors a on a.team_id=s.team_id and a.id=s.lease_actor
      where s.team_id=p_team),'[]'::jsonb);
  end if;
  if coalesce(p_id,'') !~ '^[a-zA-Z0-9_-]{1,128}$' or p_expected is null or p_expected<0 or p_token is null
     or coalesce(p_action,'') not in ('save','acquire','release','renew') then raise exception '[INVALID_ACTION] 协作操作无效'; end if;
  select * into row from collab_sessions where team_id=p_team and id=p_id for update;
  req := coalesce(row.requirement_id,(p_snapshot->>'requirementId')::bigint);
  if req is null then raise exception '[SESSION_NOT_FOUND] 会话不存在'; end if;
  perform private.workflow_resolve_access(p_team,'req:'||req,p_action<>'release');
  live := coalesce(row.lease_expires>clock_timestamp(),false);
  if live then
    select token_hash into secret from private.collab_leases where team_id=p_team and id=p_id;
    if p_action='acquire' or actor is distinct from row.lease_actor or not private.workflow_const_eq(secret,private.workflow_hash(p_token)) then
      select display_name into holder from team_actors where team_id=p_team and id=row.lease_actor;
      raise exception '[LEASE_HELD] % 正在本机执行%',coalesce(holder,'其他成员'),row.snapshot->'stages'->((row.snapshot->>'stageIndex')::int)->>'title';
    end if;
  elsif p_action in ('renew','release') or (p_action='save' and p_token<>'') then
    raise exception '[LEASE_EXPIRED] 协作执行租约已过期';
  end if;
  if (p_action in ('acquire','save') or (p_action='renew' and p_expected>0)) and coalesce(row.revision,0)<>p_expected then
    if p_action='save' and row.revision=p_expected+1 and row.snapshot=p_snapshot then return '[]'; end if;
    raise exception '[CAS_CONFLICT] 协作版本冲突，请对照最新版本后合并';
  end if;
  if p_action='save' then
    if p_snapshot->>'id' is distinct from p_id or p_snapshot->>'requirementId' is distinct from req::text
      or p_snapshot->>'revision' is distinct from p_expected::text or (p_token<>'' and position(p_token in p_snapshot::text)>0) then
      raise exception '[INVALID_SESSION] 协作会话标识无效';
    end if;
    perform private.collab_guard(p_team,actor,row.snapshot,p_snapshot,live);
    if row.id is null then
      insert into collab_sessions(team_id,id,requirement_id,revision,snapshot) values(p_team,p_id,req,1,p_snapshot)
        on conflict do nothing;
      if not found then raise exception '[CAS_CONFLICT] 协作版本冲突，请对照最新版本后合并'; end if;
    else
      update collab_sessions set snapshot=p_snapshot,revision=revision+1 where team_id=p_team and id=p_id;
    end if;
    perform private.collab_events(p_team,actor,row.snapshot,p_snapshot,p_expected+1);
  elsif p_action='release' then
    delete from private.collab_leases where team_id=p_team and id=p_id;
    update collab_sessions set lease_actor=null,lease_expires=null where team_id=p_team and id=p_id;
  else
    if p_action='acquire' then
      if length(p_token)<32 then raise exception '[INVALID_LEASE] 执行凭据无效'; end if;
      insert into private.collab_leases values(p_team,p_id,private.workflow_hash(p_token))
        on conflict(team_id,id) do update set token_hash=excluded.token_hash;
    end if;
    update collab_sessions set lease_actor=actor,lease_expires=clock_timestamp()+interval '90 seconds'
      where team_id=p_team and id=p_id;
  end if;
  return '[]';
end$$;
revoke all on function public.collab_ledger(bigint,bigint,text,text,bigint,jsonb,text) from public,anon;
grant execute on function public.collab_ledger(bigint,bigint,text,text,bigint,jsonb,text) to authenticated;
