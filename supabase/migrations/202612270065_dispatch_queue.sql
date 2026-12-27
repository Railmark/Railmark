-- Re-check grant, membership and engine on reservation, claim and start.
-- Frozen documents are always readable for consultation. Running a workflow
-- is a separate operation, subject to the session and planning guards.
create function private.dispatch_deny(j private.dispatch_jobs,n private.dispatch_nodes,extra boolean)
returns text language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  if not exists(select 1 from team_members where team_id=j.team_id and user_id=j.requester) then
    return '提问人已离队';
  elsif not exists(select 1 from team_actors where team_id=j.team_id and id=j.bot_id and enabled and kind='bot')
    or private.dispatch_lookup(j.team_id,j.bot_id)->>'version' is distinct from j.version then
    return 'Bot 授权已变更，请重新核对';
  elsif j.meter='amount' and j.engine not in ('grok','custom') then
    return '当前引擎仅支持按调用次数计量';
  elsif n.id is null or n.id is distinct from j.node_id or n.mode<>j.mode or n.revoked or n.protocol<>1
    or n.kind<>'computer' or (j.mode='personal' and n.owner_id<>j.requester) then
    return '请先选择已授权的执行电脑';
  elsif n.last_seen<=clock_timestamp()-interval '45 seconds' then
    return '执行电脑离线，请上线后手动重试';
  elsif (j.engine=any(n.engines)) is not true then
    return '执行电脑缺少指定引擎 '||j.engine;
  elsif j.mode='team' and j.engine='pi' and
    (('pi:'||split_part(j.model,'/',1))=any(n.engines)) is not true then
    return '请为 Pi 选择团队电脑已授权的模型提供商';
  elsif j.session_id is not null and not exists(
    select 1 from collab_sessions s join requirements r on r.team_id=s.team_id and r.id=s.requirement_id
      join team_actors a on a.team_id=s.team_id and a.user_id=j.requester and a.enabled and a.kind='human'
      where s.team_id=j.team_id and s.id=j.session_id and r.id=j.requirement_id
        and a.id=private.discussion_actor(j.team_id) and s.lease_actor=a.id and s.lease_expires>clock_timestamp()
        and r.state<>'canceled'
        and not exists(select 1 from versions where team_id=s.team_id and id=r.version_id and state='released')
        and not exists(select 1 from requirements parent left join versions v on v.team_id=parent.team_id and v.id=parent.version_id
          where parent.team_id=s.team_id and parent.id=r.parent_id and (parent.state='canceled' or v.state='released'))
        and exists(select 1 from private.room_people(s.team_id,s.id,s.snapshot)
          where actor_id=a.id and human and not invited)
        and exists(select 1 from private.room_people(s.team_id,s.id,s.snapshot)
          where actor_id=j.bot_id and not human and (not invited or
            j.engine in ('grok','custom') and s.snapshot#>>'{workflowSnapshot,allowGuestBots}' is distinct from 'false'))) then
    return '协作会话不可执行';
  end if;
  return private.dispatch_allow(j,extra);
end $$;
revoke all on function private.dispatch_deny(private.dispatch_jobs,private.dispatch_nodes,boolean)
  from public,anon,authenticated;

-- The task uses the immutable question and the thread's original quote, never
-- a caller-supplied command, prompt, model, document or arbitrary file path.
create function private.dispatch_task(j private.dispatch_jobs) returns jsonb
language sql stable set search_path=pg_catalog,public,pg_temp as $$
  select jsonb_build_object(
    'jobId',j.id,'botId',j.bot_id,'mode',j.mode,'engine',j.engine,'model',j.model,'meter',j.meter,
    'maxCost',j.max_cost,'currency',j.currency,'version',j.version,'requirementId',j.requirement_id,
    'role',coalesce(nullif(a.bot_config->>'roleLabel',''),nullif(a.bot_role,''),a.display_name),
    'thinking',coalesce(a.bot_config->>'reasoningEffort',''),'prompt',left(a.bot_prompt,12000),'question',coalesce(c.body,''),'title',left(r.title,500),
    'context',left(concat_ws(E'\n',r.background,r.implementation,r.scope,r.acceptance),24000),
    'quote',coalesce((select string_agg(x->>'text',E'\n' order by ord)
      from jsonb_array_elements(root.anchor) with ordinality q(x,ord)), ''),
    'history',coalesce((select jsonb_agg(d.author_name||' · '||left(d.body,1000) order by d.seq) from (
      select author_name,body,seq from requirement_comments m where m.team_id=j.team_id and m.root_id=c.root_id
        and m.seq<c.seq order by m.seq desc limit 10) d),'[]'))
  from requirements r join team_actors a on a.team_id=j.team_id and a.id=j.bot_id
  left join requirement_comments c on c.team_id=j.team_id and c.id=j.comment_id
  left join requirement_comments root on root.team_id=j.team_id and root.id=c.root_id
  where r.team_id=j.team_id and r.id=j.requirement_id
$$;
revoke all on function private.dispatch_task(private.dispatch_jobs) from public,anon,authenticated;

create function private.dispatch_request(t bigint,p jsonb,workflow boolean) returns jsonb
language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare
  j private.dispatch_jobs; prev private.dispatch_jobs; n private.dispatch_nodes; me uuid:=auth.uid();
  b bigint:=(p->>'botId')::bigint; r bigint:=(p->>'requirementId')::bigint;
  c uuid:=(p->>'commentId')::uuid; pol jsonb:=private.dispatch_lookup(t,b); owner_name text;
  sid text; target uuid; due timestamptz; err text; jid uuid;
  budget private.dispatch_limits;
begin
  if workflow then
    n:=private.dispatch_device(t,p);
    jid:=(p->>'jobId')::uuid;
    sid:=nullif(btrim(p->>'sessionId'),'');
    select display_name into owner_name from team_actors where team_id=t and id=private.discussion_actor(t);
    if c is not null or sid is null or owner_name is null or jid is null or
      p->>'model' is distinct from pol->>'model' or p->>'engine' is distinct from pol->>'engine'
      then raise exception '协作上下文或模型不符'; end if;
    if exists(select 1 from private.dispatch_jobs where team_id=t and id=jid)
      then raise exception '此执行记录已存在，请先核对'; end if;
    target:=n.id;
  else
    select author_name into owner_name from requirement_comments
      where team_id=t and requirement_id=r and id=c and author_user_id=me and b=any(bot_mentions);
    if not found then raise exception '仅可为本人已发送的提问申请答复' using errcode='42501'; end if;
    select * into prev from private.dispatch_jobs
      where team_id=t and comment_id=c and bot_id=b order by seq desc limit 1;
    if found and (prev.status not in ('failed','expired') or prev.id is distinct from (p->>'retryOf')::uuid
      or (private.dispatch_view(prev)->>'unsettled')::boolean)
      then return private.dispatch_view(prev); end if;
    if prev.id is null and p->>'retryOf' is not null then raise exception '未找到原执行记录'; end if;
    jid:=gen_random_uuid();
    target:=(p->>'nodeId')::uuid;
  end if;
  if pol is null then raise exception '请管理员先为此 Bot 配置执行授权'; end if;
  if p->>'version' is distinct from pol->>'version' or p->>'mode' is distinct from pol->>'mode'
    then raise exception '授权已变更，请重新核对'; end if;
  if pol->>'mode'='team' then
    if workflow and target is distinct from (pol->>'nodeId')::uuid then raise exception '请在指定团队电脑执行'; end if;
    target:=(pol->>'nodeId')::uuid;
  elsif not workflow and p->>'client'='web' then
    if target is distinct from (select id from private.dispatch_nodes where team_id=t and owner_id=me and preferred and not revoked)
      then raise exception '首选电脑已更换，请重新核对'; end if;
  elsif not workflow and p->>'client'='desktop' and target is null then
    raise exception '请先配对当前电脑';
  elsif target is null then
    select id into target from private.dispatch_nodes where team_id=t and owner_id=me and preferred and not revoked;
  end if;
  select * into n from private.dispatch_nodes where team_id=t and id=target
    and (mode='team' or owner_id=me) and mode=pol->>'mode';
  select * into budget from private.dispatch_limits where team_id=t;
  due:=least(clock_timestamp()+interval '30 seconds',n.last_seen+interval '45 seconds');
  j.team_id:=t; j.requirement_id:=r; j.session_id:=sid; j.requester:=me; j.node_id:=n.id;
  j.bot_id:=b; j.mode:=pol->>'mode'; j.engine:=pol->>'engine'; j.model:=pol->>'model'; j.version:=pol->>'version';
  j.meter:=pol->>'meter'; j.max_cost:=(pol->>'maxCost')::numeric;
  j.month:=date_trunc('month',clock_timestamp() at time zone coalesce(budget.zone,'UTC'))::date;
  err:=private.dispatch_deny(j,n,true);
  if workflow and err is not null then raise exception '%',err; end if;
  insert into private.dispatch_jobs(team_id,id,requirement_id,comment_id,session_id,requester,requester_name,
    bot_id,node_id,version,mode,engine,model,status,reason,expires_at,month,currency,meter,max_cost)
    values(t,jid,r,c,sid,me,owner_name,b,n.id,j.version,j.mode,j.engine,j.model,
      case when err is not null then 'failed' when workflow then 'claimed' else 'queued' end,
      err,due,j.month,coalesce(budget.currency,'CNY'),j.meter,j.max_cost) returning * into j;
  if workflow then return private.dispatch_task(j); end if;
  if err is null then
    insert into public.dispatch_signals(team_id,node_id,job_id) values(t,n.id,j.id)
      on conflict(team_id,node_id) do update set job_id=excluded.job_id;
  end if;
  return private.dispatch_view(j);
end $$;
revoke all on function private.dispatch_request(bigint,jsonb,boolean) from public,anon,authenticated;
