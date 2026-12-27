-- Room writes use their own lock and sequence. Reading the workflow snapshot
-- never acquires the execution lease or advances the workflow revision.
create table private.collab_room_members (
  team_id bigint, session_id text, actor_id bigint, invited boolean not null default false,
  read_through bigint not null default 0, preference jsonb not null default '{}',
  primary key(team_id,session_id,actor_id),
  foreign key(team_id,session_id) references public.collab_sessions(team_id,id) on delete cascade
);
create table private.collab_room_messages (
  team_id bigint, session_id text, seq bigint, id uuid not null, actor_id bigint not null,
  kind text not null, body text not null, mentions bigint[] not null, recipients bigint[] not null,
  reply_to text, reply_actor bigint, created_at timestamptz not null default clock_timestamp(),
  primary key(team_id,session_id,seq), unique(team_id,session_id,id),
  foreign key(team_id,session_id) references public.collab_sessions(team_id,id) on delete cascade
);
-- Only an invalidation signal is public. The RPC projects personal settings
-- and receipts exclusively for the authenticated actor.
create table public.collab_room_updates (
  team_id bigint, session_id text, version bigint not null default 0,
  primary key(team_id,session_id),
  foreign key(team_id,session_id) references public.collab_sessions(team_id,id) on delete cascade
);
alter table public.collab_room_updates enable row level security;
revoke all on public.collab_room_updates from public,anon,authenticated;
grant select on public.collab_room_updates to authenticated;
create policy collab_room_read on public.collab_room_updates for select to authenticated
  using (private.discussion_actor(team_id) is not null);
do $$begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    alter publication supabase_realtime add table public.collab_room_updates;
  end if;
end$$;

create function private.room_people(t bigint, sid text, snapshot jsonb)
returns table(actor_id bigint, invited boolean, human boolean)
language sql stable set search_path=pg_catalog,public as $$
  with assigned as (
    select (snapshot->>'creatorActorId')::bigint as id
    union select (snapshot#>>'{gate,ownerActorId}')::bigint
    union select (s->>'actorId')::bigint from jsonb_array_elements(snapshot->'stages') s
    union select (s->>'approverId')::bigint from jsonb_array_elements(snapshot->'stages') s
    union select v::bigint from jsonb_array_elements(snapshot->'stages') s, jsonb_each_text(s->'targetActors') e(k,v)
    union select (m->>'actorId')::bigint from jsonb_array_elements(snapshot->'messages') m
      where not snapshot ? 'creatorActorId' and m->>'type'='human'
    union select (m->>'actorId')::bigint from jsonb_array_elements(snapshot->'comments') m
      where not snapshot ? 'creatorActorId'
  )
  select a.id, not exists(select 1 from assigned where id=a.id), a.kind='human'
  from public.team_actors a
  left join public.team_members m using(team_id,user_id)
  where a.team_id=t and a.enabled and (a.kind='bot' or m.user_id is not null)
    and (exists(select 1 from assigned where id=a.id) or exists(
      select 1 from private.collab_room_members r
      where r.team_id=t and r.session_id=sid and r.actor_id=a.id and r.invited))
$$;
revoke all on function private.room_people(bigint,text,jsonb) from public,anon,authenticated;

create function private.room_view(t bigint, me bigint, sid text, snapshot jsonb)
returns jsonb language sql stable set search_path=pg_catalog,public as $$
  with people as (select * from private.room_people(t,sid,snapshot)),
  state as (
    select coalesce(max(read_through),0) as cursor, coalesce(jsonb_agg(preference)->0,'{}') as pref
    from private.collab_room_members where team_id=t and session_id=sid and actor_id=me
  )
  select jsonb_build_object(
    'memberIds',coalesce((select jsonb_agg(actor_id order by actor_id) from people),'[]'),
    'invitedIds',coalesce((select jsonb_agg(actor_id order by actor_id) from people where invited),'[]'),
    'isMember',exists(select 1 from people where actor_id=me),
    'version',coalesce((select version from public.collab_room_updates where team_id=t and session_id=sid),0),
    'canInvite',exists(select 1 from people where actor_id=me) and snapshot#>>'{workflowSnapshot,allowInvites}' is distinct from 'false',
    'canManage',coalesce((snapshot->>'creatorActorId')::bigint=me,false) or private.is_team_admin(t),
    'preference',state.pref,'readThrough',state.cursor,
    'messages',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',id,'seq',seq,'kind',kind,'actorId',actor_id,'text',body,'mentions',mentions,
      'createdAt',created_at,'replyTo',reply_to,'replyActorId',reply_actor,
      'received',me=any(recipients))) order by seq)
      from private.collab_room_messages where team_id=t and session_id=sid),'[]')
  ) from state
$$;
revoke all on function private.room_view(bigint,bigint,text,jsonb) from public,anon,authenticated;

create function public.collab_room(p_team bigint,p_actor bigint,p_session text,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
  me bigint; s public.collab_sessions; target bigint; recipients bigint[]; mentions bigint[];
  cid uuid; content text; reply text; author bigint; prior private.collab_room_messages;
  cursor_value bigint; next_seq bigint; existing boolean;
begin
  if p_action is distinct from 'list' then
    perform 1 from public.teams where id=p_team for share;
  end if;
  me := private.discussion_actor(p_team);
  if me is null or me is distinct from p_actor then
    raise exception '[PERMISSION_DENIED] 当前账号无权访问群聊' using errcode='42501';
  end if;
  if p_action='list' then
    if p_session<>'' then
      select * into s from public.collab_sessions where team_id=p_team and id=p_session;
      if not found then raise exception '[ROOM_NOT_FOUND] 会话不存在'; end if;
      return private.room_view(p_team,me,p_session,s.snapshot);
    end if;
    return coalesce((select jsonb_object_agg(id,private.room_view(p_team,me,id,snapshot))
      from public.collab_sessions where team_id=p_team),'{}');
  end if;
  if coalesce(p_action,'') not in ('send','invite','remove','read','prefer')
    or jsonb_typeof(p_data) is distinct from 'object' then raise exception '[INVALID_ROOM] 群操作无效'; end if;
  select * into s from public.collab_sessions where team_id=p_team and id=p_session;
  if not found then raise exception '[ROOM_NOT_FOUND] 会话不存在'; end if;
  if p_action in ('send','invite','remove') then
    perform private.workflow_resolve_access(p_team,'req:'||s.requirement_id,true);
  end if;
  insert into public.collab_room_updates(team_id,session_id) values(p_team,p_session)
    on conflict do nothing;
  select version+1 into next_seq from public.collab_room_updates
    where team_id=p_team and session_id=p_session for update;
  select * into s from public.collab_sessions where team_id=p_team and id=p_session;
  select coalesce(array_agg(actor_id),'{}') into recipients
    from private.room_people(p_team,p_session,s.snapshot) where human;
  if p_action in ('send','invite') and not me=any(recipients) then
    raise exception '[ROOM_DENIED] 仅群成员可发言或邀请' using errcode='42501';
  end if;
  if p_action in ('invite','remove') then
    target := (p_data->>'actorId')::bigint;
    if target is null or not exists(select 1 from team_actors a join team_members m using(team_id,user_id)
      where a.team_id=p_team and a.id=target and a.kind='human' and a.enabled) then
      raise exception '[INVALID_ACTOR] 仅可邀请已绑定账号的团队成员';
    end if;
    if p_action='remove' then
      if target<>me and (s.snapshot->>'creatorActorId')::bigint is distinct from me and not private.is_team_admin(p_team) then
        raise exception '[ROOM_DENIED] 无权移除群成员' using errcode='42501';
      end if;
      if not exists(select 1 from private.room_people(p_team,p_session,s.snapshot)
        where actor_id=target and invited) then raise exception '[ROOM_DENIED] 仅可移除临时成员'; end if;
      update private.collab_room_members set invited=false where team_id=p_team and session_id=p_session and actor_id=target;
    else
      if s.snapshot#>>'{workflowSnapshot,allowInvites}'='false' then raise exception '[ROOM_DENIED] 当前流程禁止临时邀请'; end if;
      if target=any(recipients) then raise exception '[ROOM_MEMBER] 已是群成员'; end if;
      insert into private.collab_room_members(team_id,session_id,actor_id,invited)
        values(p_team,p_session,target,true)
        on conflict(team_id,session_id,actor_id) do update set invited=true;
      insert into private.collab_room_messages(team_id,session_id,seq,id,actor_id,kind,body,mentions,recipients)
        values(p_team,p_session,next_seq,gen_random_uuid(),me,'invite','',array[target],array[target]);
    end if;
  elsif p_action='send' then
    cid := (p_data->>'id')::uuid;
    content := btrim(p_data->>'text');
    reply := p_data->>'replyTo';
    if cid is null or jsonb_typeof(p_data->'text') is distinct from 'string'
      or length(content) not between 1 and 8000 or content !~ '[^[:space:]]'
      or jsonb_typeof(p_data->'mentions') is distinct from 'array'
      or p_data - array['id','text','replyTo','mentions'] <> '{}'
      or exists(select 1 from jsonb_array_elements(p_data->'mentions') x where jsonb_typeof(x)<>'number') then
      raise exception '[INVALID_MESSAGE] 群消息格式无效';
    end if;
    perform private.workflow_scan_safe(jsonb_build_object('text',content));
    select coalesce(array_agg(distinct x::bigint order by x::bigint),'{}') into mentions
      from jsonb_array_elements_text(p_data->'mentions') x;
    select * into prior from private.collab_room_messages where team_id=p_team and session_id=p_session and id=cid;
    existing := found;
    if existing then
      if prior.actor_id<>me or prior.body<>content or prior.mentions<>mentions or prior.reply_to is distinct from reply then
        raise exception '[INVALID_MESSAGE] 消息编号已使用';
      end if;
    else
      if not mentions <@ recipients or exists(select 1 from public.team_actors a where a.team_id=p_team
        and a.id=any(mentions) and position('@'||a.display_name in content)=0) then
        raise exception '[INVALID_ACTOR] 请提及当前群内有效真人成员';
      end if;
      if reply is not null then
        select actor_id into author from private.collab_room_messages where team_id=p_team and session_id=p_session
          and id::text=reply and kind='message';
        if not found then
          select (v->>'actorId')::bigint into author from jsonb_array_elements(s.snapshot->'messages') v where v->>'id'=reply;
        end if;
        if author is null then raise exception '[INVALID_REPLY] 引用消息不属于当前群'; end if;
      end if;
      if exists(select 1 from jsonb_array_elements(s.snapshot->'messages') v where v->>'id'=cid::text) then
        raise exception '[INVALID_MESSAGE] 消息编号已使用';
      end if;
      insert into private.collab_room_messages(team_id,session_id,seq,id,actor_id,kind,body,mentions,recipients,reply_to,reply_actor)
        values(p_team,p_session,next_seq,cid,me,'message',content,mentions,array_remove(recipients,me),reply,author);
    end if;
  elsif p_action='read' then
    cursor_value := (p_data->>'through')::bigint;
    if cursor_value is null or cursor_value<0 or cursor_value>coalesce((select max(seq)
      from private.collab_room_messages where team_id=p_team and session_id=p_session),0) then
      raise exception '[INVALID_READ] 已读位置无效';
    end if;
    if cursor_value<=coalesce((select read_through from private.collab_room_members
       where team_id=p_team and session_id=p_session and actor_id=me),0) then
      return private.room_view(p_team,me,p_session,s.snapshot);
    end if;
    insert into private.collab_room_members(team_id,session_id,actor_id,read_through)
      values(p_team,p_session,me,cursor_value) on conflict(team_id,session_id,actor_id)
      do update set read_through=greatest(collab_room_members.read_through,excluded.read_through);
  else
    if p_data - array['pinnedAt','muted','archived','nickname'] <> '{}'
      or (p_data ? 'pinnedAt' and jsonb_typeof(p_data->'pinnedAt') not in ('null','number'))
      or (p_data ? 'muted' and jsonb_typeof(p_data->'muted')<>'boolean')
      or (p_data ? 'archived' and jsonb_typeof(p_data->'archived')<>'boolean')
      or (p_data ? 'nickname' and (jsonb_typeof(p_data->'nickname')<>'string' or length(p_data->>'nickname')>80)) then
      raise exception '[INVALID_PREFERENCE] 群偏好无效';
    end if;
    insert into private.collab_room_members(team_id,session_id,actor_id,preference)
      values(p_team,p_session,me,jsonb_strip_nulls(p_data)) on conflict(team_id,session_id,actor_id)
      do update set preference=jsonb_strip_nulls(collab_room_members.preference||p_data);
  end if;
  if not coalesce(existing,false) then
    update public.collab_room_updates set version=next_seq where team_id=p_team and session_id=p_session;
  end if;
  return private.room_view(p_team,me,p_session,s.snapshot);
end$$;
revoke all on function public.collab_room(bigint,bigint,text,text,jsonb) from public,anon;
grant execute on function public.collab_room(bigint,bigint,text,text,jsonb) to authenticated;
