-- A policy revision includes the live actor's role, engine and prompt. A
-- change after selecting a Bot requires fresh user consent, even at retry.
create function private.dispatch_lookup(t bigint,b bigint) returns jsonb
language sql stable set search_path=pg_catalog,public,pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'botId',b,'mode',d.mode,'meter',d.meter,'model',d.model,'engine',coalesce(nullif(a.bot_engine,''),'codex'),
    'nodeId',d.node_id,'maxCost',d.max_cost,'version',encode(sha256(convert_to(
      jsonb_build_array(d.generation,a.bot_engine,a.bot_role,a.bot_config,a.bot_prompt,a.enabled)::text,'UTF8')),'hex')))
  from private.dispatch_policy d join team_actors a on a.team_id=d.team_id and a.id=d.bot_id
  where d.team_id=t and d.bot_id=b and a.kind='bot'
$$;
revoke all on function private.dispatch_lookup(bigint,bigint) from public,anon,authenticated;

create function private.dispatch_config(t bigint,op text,p jsonb) returns jsonb
language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare
  n private.dispatch_nodes; admin boolean:=private.is_team_admin(t);
  nid uuid:=(p->>'id')::uuid; mode_in text:=p->>'mode'; me uuid:=auth.uid();
  old_budget private.dispatch_limits; b bigint:=(p->>'botId')::bigint;
  chosen uuid:=(p->>'nodeId')::uuid; first_node boolean;
begin
  if op='pair' then
    if mode_in='team' and not admin then raise exception '仅管理员可配对团队电脑'; end if;
    if coalesce(p->>'kind','computer')<>'computer' or coalesce(p->>'protocol','1')<>'1'
      or coalesce(p->>'secret','') !~ '^[a-f0-9]{64}$' or jsonb_typeof(p->'engines') is distinct from 'array'
      or jsonb_array_length(p->'engines')>32 then raise exception '电脑授权信息无效'; end if;
    select * into n from private.dispatch_nodes where team_id=t and id=nid;
    if (p->>'probe')::boolean then
      return to_jsonb(case when n.id is null then 'missing'
        when n.revoked or n.owner_id<>me or n.mode is distinct from mode_in
          or n.proof<>sha256(convert_to(p->>'secret','UTF8')) then 'retired' else 'active' end);
    end if;
    if found then
      if n.revoked or n.owner_id<>me or n.mode is distinct from mode_in
        or n.proof<>sha256(convert_to(p->>'secret','UTF8')) then raise exception '请重新配对电脑'; end if;
      if (p->>'pending')::boolean and n.last_seen='epoch' then
        update private.dispatch_nodes set name=btrim(p->>'name'),engines=array(select jsonb_array_elements_text(p->'engines'))
          where team_id=t and id=nid;
      end if;
      return 'true';
    end if;
    first_node:=mode_in='personal' and not exists(
      select 1 from private.dispatch_nodes where team_id=t and owner_id=me and preferred and not revoked);
    insert into private.dispatch_nodes(team_id,id,owner_id,proof,mode,name,engines,preferred,last_seen)
      values(t,nid,me,sha256(convert_to(p->>'secret','UTF8')),mode_in,btrim(p->>'name'),
        array(select jsonb_array_elements_text(p->'engines')),first_node,
        case when (p->>'pending')::boolean then 'epoch'::timestamptz else clock_timestamp() end);
  elsif op in ('prefer','revoke') then
    select * into n from private.dispatch_nodes where team_id=t and id=nid;
    if not found or not (n.owner_id=me or n.mode='team' and admin) then raise exception '无权管理该电脑'; end if;
    if op='prefer' then
      if n.revoked or n.mode<>'personal' then raise exception '请选择自己的已授权电脑'; end if;
      update private.dispatch_nodes set preferred=false where team_id=t and owner_id=me and preferred;
      update private.dispatch_nodes set preferred=true where team_id=t and id=nid;
    else
      update private.dispatch_nodes set revoked=true,preferred=false where team_id=t and id=nid;
      update private.dispatch_jobs set status='failed',reason='执行电脑已解绑'
        where team_id=t and node_id=nid and status in ('queued','claimed');
    end if;
  elsif not admin then
    raise exception '仅管理员可调整授权或预算';
  elsif op='policy' then
    if not exists(select 1 from team_actors where team_id=t and id=b and kind='bot' and enabled)
      then raise exception 'Bot 不可用'; end if;
    if p->>'meter'='amount' and not exists(select 1 from team_actors where team_id=t and id=b
      and bot_engine in ('grok','custom')) then raise exception '当前引擎仅支持按调用次数计量'; end if;
    if mode_in='team' and not exists(select 1 from private.dispatch_nodes where team_id=t
      and id=chosen and mode='team' and not revoked) then raise exception '请选择团队已授权的电脑'; end if;
    if mode_in='team' and exists(select 1 from team_actors where team_id=t and id=b and bot_engine='pi')
      and not exists(select 1 from private.dispatch_nodes where team_id=t and id=chosen
        and btrim(p->>'model') ~ '^(openai|anthropic|google|xai)/[A-Za-z0-9]'
        and 'pi:'||split_part(btrim(p->>'model'),'/',1)=any(engines))
      then raise exception '请为 Pi 选择团队电脑已授权的模型提供商'; end if;
    insert into private.dispatch_policy(team_id,bot_id,node_id,mode,meter,max_cost,model)
      values(t,b,case when mode_in='team' then chosen end,mode_in,p->>'meter',
        case when p->>'meter'='amount' then (p->>'maxCost')::numeric end,btrim(p->>'model'))
      on conflict(team_id,bot_id) do update set generation=gen_random_uuid(),node_id=excluded.node_id,
        mode=excluded.mode,meter=excluded.meter,max_cost=excluded.max_cost,model=excluded.model;
    update private.dispatch_jobs set status='failed',reason='授权已变更，请重新核对'
      where team_id=t and bot_id=b and status in ('queued','claimed');
  elsif op='budget' then
    if not exists(select 1 from pg_timezone_names where name=p->>'timezone')
      then raise exception '请选择有效的结算时区'; end if;
    select * into old_budget from private.dispatch_limits where team_id=t;
    if found and (old_budget.currency<>p->>'currency' or old_budget.zone<>p->>'timezone')
      and exists(select 1 from private.dispatch_jobs where team_id=t and mode='team'
        and (started or status in ('queued','claimed'))
        and (month=date_trunc('month',clock_timestamp() at time zone old_budget.zone)::date
          or month=date_trunc('month',clock_timestamp() at time zone (p->>'timezone'))::date))
      then raise exception '本月已有用量，不能更改结算时区或币种'; end if;
    insert into private.dispatch_limits(team_id,currency,zone,amount,calls)
      values(t,p->>'currency',p->>'timezone',(p->>'amount')::numeric,(p->>'calls')::int)
      on conflict(team_id) do update set currency=excluded.currency,zone=excluded.zone,
        amount=excluded.amount,calls=excluded.calls;
  else
    raise exception '不支持的授权操作';
  end if;
  return 'true';
end $$;
revoke all on function private.dispatch_config(bigint,text,jsonb) from public,anon,authenticated;

create function private.dispatch_device(t bigint,p jsonb) returns private.dispatch_nodes
language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare n private.dispatch_nodes;
begin
  select * into n from private.dispatch_nodes where team_id=t and id=(p->>'id')::uuid
    and owner_id=auth.uid() and not revoked and kind='computer' and protocol=1
    and proof=sha256(convert_to(p->>'secret','UTF8'));
  if not found or (n.mode='team' and not private.is_team_admin(t)) then
    raise exception '此电脑未授权，请重新配对' using errcode='42501';
  end if;
  return n;
end $$;
revoke all on function private.dispatch_device(bigint,jsonb) from public,anon,authenticated;
