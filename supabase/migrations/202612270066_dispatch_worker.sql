create function private.dispatch_claim(t bigint,p jsonb) returns jsonb
language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare n private.dispatch_nodes:=private.dispatch_device(t,p); j private.dispatch_jobs; err text;
begin
  if jsonb_typeof(p->'engines') is distinct from 'array' or jsonb_array_length(p->'engines')>32
    or coalesce(p->>'protocol','1')<>'1' then raise exception '执行引擎信息无效'; end if;
  update private.dispatch_nodes set last_seen=clock_timestamp(),engines=array(select jsonb_array_elements_text(p->'engines'))
    where team_id=t and id=n.id returning * into n;
  if (p->>'heartbeat')::boolean then return 'null'; end if;
  for j in select * from private.dispatch_jobs where team_id=t and node_id=n.id and status='queued' order by seq loop
    err:=private.dispatch_deny(j,n,false);
    if err is not null then
      update private.dispatch_jobs set status='failed',reason=err where team_id=t and id=j.id;
      continue;
    end if;
    update private.dispatch_jobs set status='claimed',expires_at=clock_timestamp()+interval '30 seconds'
      where team_id=t and id=j.id;
    return private.dispatch_task(j);
  end loop;
  return 'null';
end $$;
revoke all on function private.dispatch_claim(bigint,jsonb) from public,anon,authenticated;

create function private.dispatch_start(t bigint,p jsonb) returns jsonb
language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare n private.dispatch_nodes:=private.dispatch_device(t,p); j private.dispatch_jobs; err text;
begin
  select * into j from private.dispatch_jobs where team_id=t and node_id=n.id and id=(p->>'jobId')::uuid;
  if not found or j.status<>'claimed' then raise exception '任务尚未领取、已启动或已失效'; end if;
  err:=private.dispatch_deny(j,n,false);
  if err is not null then raise exception '%',err; end if;
  -- This is a single-use permit, deliberately not replayable on timeout.
  update private.dispatch_jobs set status='started',started=true,expires_at=clock_timestamp()
    + case when j.session_id is null then interval '10 minutes' else interval '15 minutes' end
    where team_id=t and id=j.id;
  return 'true';
end $$;
revoke all on function private.dispatch_start(bigint,jsonb) from public,anon,authenticated;

create function private.dispatch_finish(t bigint,p jsonb) returns jsonb
language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare
  n private.dispatch_nodes:=private.dispatch_device(t,p);
  j private.dispatch_jobs; c requirement_comments; a team_actors;
  result text:=nullif(btrim(p->>'answer'),''); err text;
  ran boolean:=(p->>'started')::boolean; reply uuid;
begin
  select * into j from private.dispatch_jobs where team_id=t and node_id=n.id and id=(p->>'jobId')::uuid;
  if not found then raise exception '无权回传该任务' using errcode='42501'; end if;
  if j.status in ('answered','failed','expired') then return private.dispatch_view(j); end if;
  if ran is null or j.status='queued' or (ran and j.status='claimed') then raise exception '任务未获启动许可'; end if;
  if j.status='unknown' then
    err:='任务已超时，仅核对用量';
  elsif not ran then
    err:='执行前检查未通过，请核对电脑授权和引擎';
  elsif coalesce(p->>'error','')<>'' then
    err:=case p->>'error'
      when 'configuration' then '启动失败，请核对电脑授权和引擎'
      when 'timeout' then '调用已超时，请手动重试'
      when 'invalid' then '未收到有效的 Bot 回复'
      else '执行失败，请检查电脑后手动重试' end;
  elsif j.comment_id is not null then
    select * into a from team_actors where team_id=t and id=j.bot_id and kind='bot' and enabled;
    select * into c from requirement_comments where team_id=t and id=j.comment_id
      and requirement_id=j.requirement_id and author_user_id=j.requester and j.bot_id=any(bot_mentions);
    if not found or a.id is null or private.dispatch_lookup(t,j.bot_id)->>'version' is distinct from j.version
      or not exists(select 1 from team_members where team_id=t and user_id=j.requester) then
      err:='授权已变更，未写入回复';
    elsif result is null or result !~ '[^[:space:]]' or char_length(result)>8000 then
      err:='未收到有效的 Bot 回复';
    else
      reply:=gen_random_uuid();
      insert into requirement_comments(team_id,requirement_id,id,author_id,author_name,body,reply_to,root_id)
        values(t,j.requirement_id,reply,j.bot_id,a.display_name,result,j.comment_id,c.root_id);
    end if;
  end if;
  update private.dispatch_jobs set started=ran,reply_id=reply,reason=err,
    status=case when err is null then 'answered' else 'failed' end,
    tokens=case when ran then (p->>'tokens')::bigint end,
    cost=case when ran then (p->>'cost')::numeric end
    where team_id=t and id=j.id returning * into j;
  return private.dispatch_view(j);
end $$;
revoke all on function private.dispatch_finish(bigint,jsonb) from public,anon,authenticated;

create function public.dispatch(t bigint,account uuid,op text,p jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if account is null or account is distinct from auth.uid() or not private.is_team_member(t)
    then raise exception '无权访问执行记录' using errcode='42501'; end if;
  if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>131072 then raise exception '执行请求无效'; end if;
  -- Serialize reservations, accounting and policy changes per team. Reads
  -- use the same gate to retire any expired lease before exposing retry.
  perform 1 from teams where id=t for share;
  perform 1 from team_members where team_id=t and user_id=account for share;
  if not found then raise exception '成员授权已撤销' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('railmark-dispatch:'||t,0));
  update private.dispatch_jobs set
    status=case when started then 'unknown' else 'expired' end,
    reason=case when started then '执行结果待核对' else '领取已超时，请手动重试' end
    where team_id=t and status in ('queued','claimed','started') and expires_at<=clock_timestamp();
  case
    when op='state' then return private.dispatch_state(t,(p->>'requirementId')::bigint);
    when op='lookup' then return coalesce(private.dispatch_lookup(t,(p->>'botId')::bigint),'null'::jsonb);
    when op in ('pair','prefer','revoke','policy','budget') then return private.dispatch_config(t,op,p);
    when op='reconcile' then return private.dispatch_reconcile(t,p);
    when op in ('ask','reserve') then return private.dispatch_request(t,p,op='reserve');
    when op='claim' then return private.dispatch_claim(t,p);
    when op='start' then return private.dispatch_start(t,p);
    when op='finish' then return private.dispatch_finish(t,p);
    else raise exception '未知的执行操作';
  end case;
end $$;
revoke all on function public.dispatch(bigint,uuid,text,jsonb) from public,anon;
grant execute on function public.dispatch(bigint,uuid,text,jsonb) to authenticated;
