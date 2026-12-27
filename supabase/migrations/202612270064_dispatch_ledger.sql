create function private.dispatch_usage(t bigint) returns jsonb
language sql stable set search_path=pg_catalog,public,pg_temp as $$
  with limits as (
    select date_trunc('month',clock_timestamp() at time zone coalesce(b.zone,'UTC'))::date period,
      b.calls,b.amount from (values(t)) x(id) left join private.dispatch_limits b on b.team_id=x.id
  ), totals as (
    select
      coalesce(sum(cost) filter(where meter='amount' and started),0) amount,
      count(*) filter(where meter='calls' and started and status in ('answered','failed')) calls,
      coalesce(sum(max_cost) filter(where meter='amount' and cost is null
        and (started or status in ('queued','claimed'))),0) held_amount,
      count(*) filter(where meter='calls' and status in ('queued','claimed','started','unknown')) held_calls,
      sum(tokens) filter(where started) tokens, count(*) filter(where started and tokens is null) missing
    from private.dispatch_jobs where team_id=t and mode='team' and month=(select period from limits)
  )
  select jsonb_build_object('month',to_char(period,'YYYY-MM'),'amount',a.amount,'calls',a.calls,
    'reservedAmount',a.held_amount,'reservedCalls',a.held_calls,'tokens',tokens,'unknownTokens',missing,
    'warnAmount',coalesce(l.amount>0 and (a.amount+a.held_amount)>=l.amount*0.8,false),
    'warnCalls',coalesce(l.calls>0 and (a.calls+a.held_calls)>=l.calls*0.8,false))
    from totals a,limits l
$$;
revoke all on function private.dispatch_usage(bigint) from public,anon,authenticated;

create function private.dispatch_allow(j private.dispatch_jobs, extra boolean) returns text
language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare b private.dispatch_limits; u jsonb;
begin
  if j.mode<>'team' then return null; end if;
  select * into b from private.dispatch_limits where team_id=j.team_id;
  if not found then return '请管理员先设置团队月度预算'; end if;
  u:=private.dispatch_usage(j.team_id);
  if to_char(j.month,'YYYY-MM')<>u->>'month' then return '已跨结算月，请手动重试'; end if;
  if j.meter='amount' then
    if (u->>'amount')::numeric + (u->>'reservedAmount')::numeric + (case when extra then j.max_cost else 0 end) >b.amount
      then return '团队月度金额不足'; end if;
  elsif (u->>'calls')::bigint+(u->>'reservedCalls')::bigint+extra::int>b.calls
    then return '团队月度调用次数已用尽'; end if;
  return null;
end $$;
revoke all on function private.dispatch_allow(private.dispatch_jobs,boolean) from public,anon,authenticated;

create function private.dispatch_view(j private.dispatch_jobs) returns jsonb
language sql stable set search_path=pg_catalog,public,pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id',j.id,'requirementId',j.requirement_id,'commentId',j.comment_id,
    'sessionId',j.session_id,'botId',j.bot_id,'mode',j.mode,'meter',j.meter,
    'nodeId',case when j.mode='team' or j.requester=auth.uid() then j.node_id end,
    'engine',j.engine,'model',j.model,'version',j.version,'status',j.status,'reason',j.reason,'replyId',j.reply_id,
    'requester',j.requester_name,'mine',j.requester=auth.uid(),'createdAt',j.created_at,'expiresAt',j.expires_at,
    'tokens',case when j.mode='team' or j.requester=auth.uid() then j.tokens end,
    'cost',case when j.mode='team' or j.requester=auth.uid() then j.cost end,
    'maxCost',j.max_cost,'currency',j.currency,'started',j.started,'unsettled',
    j.status='unknown' or (j.status in ('answered','failed') and j.started and j.meter='amount' and j.cost is null)))
$$;
revoke all on function private.dispatch_view(private.dispatch_jobs) from public,anon,authenticated;

create function private.dispatch_state(t bigint,r bigint) returns jsonb
language sql stable set search_path=pg_catalog,public,pg_temp as $$
  select jsonb_build_object(
    'nodes',coalesce((select jsonb_agg(jsonb_build_object(
      'id',id,'name',name,'kind',kind,'protocol',protocol,'mode',mode,'engines',engines,
      'preferred',preferred,'mine',owner_id=auth.uid(),'lastSeen',last_seen,
      'online',last_seen>clock_timestamp()-interval '45 seconds') order by preferred desc,name,id)
      from private.dispatch_nodes where team_id=t and not revoked and (mode='team' or owner_id=auth.uid())),'[]'),
    'policies',coalesce((select jsonb_agg(private.dispatch_lookup(t,bot_id) order by bot_id)
      from private.dispatch_policy where team_id=t),'[]'),
    'budget',(select jsonb_build_object('currency',currency,'timezone',zone,'amount',amount,'calls',calls)
      from private.dispatch_limits where team_id=t),
    'usage',private.dispatch_usage(t),
    'jobs',coalesce((select jsonb_agg(private.dispatch_view(q.j) order by (q.j).seq desc) from (
      select j,row_number() over(order by seq desc) as pos from private.dispatch_jobs j where team_id=t
      and (case when r is not null then requirement_id=r and comment_id is not null
        else requester=auth.uid() or mode='team' and private.is_team_admin(t) end)) q
      where r is not null or pos<=100 or (q.j).status='unknown'
        or ((q.j).meter='amount' and (q.j).started and (q.j).cost is null)),'[]'))
$$;
revoke all on function private.dispatch_state(bigint,bigint) from public,anon,authenticated;

create function private.dispatch_reconcile(t bigint,p jsonb) returns jsonb
language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare
  j private.dispatch_jobs;
  was_started boolean:=(p->>'started')::boolean;
  fee numeric:=(p->>'cost')::numeric;
begin
  select * into j from private.dispatch_jobs where team_id=t and id=(p->>'jobId')::uuid;
  if not found or not (case j.mode when 'team' then private.is_team_admin(t) else j.requester=auth.uid() end)
    then raise exception '无权结算此项用量'; end if;
  if j.reconciled_at is not null then return 'true'; end if;
  if (private.dispatch_view(j)->>'unsettled')::boolean is not true or was_started is null
    or (j.status<>'unknown' and not was_started)
    or (j.meter='amount' and was_started and fee is null)
    then raise exception '请核对执行状态和实际费用'; end if;
  update private.dispatch_jobs set reconciled_by=auth.uid(),reconciled_at=clock_timestamp(),
    started=was_started,cost=case when was_started then fee end,
    status=case when j.status='unknown' then 'failed' else j.status end,
    reason=case when j.status='unknown' then '已核对用量，未收到有效回复' else j.reason end
    where team_id=t and id=j.id;
  return 'true';
end $$;
revoke all on function private.dispatch_reconcile(bigint,jsonb) from public,anon,authenticated;
