-- Preserve the comment RPC and its existing receipts. A reply can mention someone
-- other than the author of the parent comment.
create or replace function public.discussion_inbox(t bigint,account uuid,seen uuid[] default null) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if account is distinct from auth.uid() or not private.is_team_member(t)
    then raise exception '无权访问消息' using errcode='42501'; end if;
  if seen is not null then
    update discussion_notifications set read_at=now()
      where team_id=t and recipient_user_id=account and comment_id=any(seen) and read_at is null;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'requirementId',c.requirement_id,
      'authorName',c.author_name,'authorId',coalesce(c.author_id,0),'createdAt',c.created_at,
      'repliedToMe',coalesce(parent.author_user_id=account,false),
      'mentioned',coalesce(n.recipient=any(c.mentions),false),'readAt',n.read_at,'excerpt',left(c.body,120)) order by c.seq desc)
    from discussion_notifications n join requirement_comments c on c.team_id=t and c.id=n.comment_id
    join requirements r on r.team_id=t and r.id=c.requirement_id
    left join requirement_comments parent on parent.team_id=t and parent.requirement_id=c.requirement_id and parent.id=c.reply_to
    where n.team_id=t and n.recipient_user_id=account),'[]');
end $$;

-- Persist only references to decisions. The existing sources continue to own
-- all message content, membership, approvals, room read positions and leases.
create table if not exists private.inbox_entries (
  seq bigint generated always as identity primary key,
  team_id bigint not null, account_id uuid not null, recipient bigint not null,
  event_id text not null, kind text not null check(kind in ('gate','handoff','result','group','activity')),
  requirement_id bigint not null, session_id text, message_id text, revision bigint,
  actor_id bigint, status text, outcome text, created_at timestamptz not null default clock_timestamp(), read_at timestamptz,
  unique(team_id,account_id,recipient,event_id),
  foreign key(team_id,requirement_id) references public.requirements(team_id,id) on delete cascade,
  foreign key(team_id,session_id) references public.collab_sessions(team_id,id) on delete cascade
);
create index if not exists inbox_account_seq on private.inbox_entries(team_id,account_id,recipient,seq desc);
create index if not exists inbox_open_handoffs on private.inbox_entries(team_id,requirement_id)
  where kind='handoff' and outcome is null;
alter table private.inbox_entries enable row level security;
revoke all on private.inbox_entries from public,anon,authenticated;

-- Public realtime carries a per-account invalidation only.
create table if not exists public.personal_inbox_updates (
  team_id bigint references public.teams(id) on delete cascade,
  account_id uuid not null, version bigint not null default 1,
  primary key(team_id,account_id)
);
alter table public.personal_inbox_updates enable row level security;
revoke all on public.personal_inbox_updates from public,anon,authenticated;
grant select on public.personal_inbox_updates to authenticated;
drop policy if exists own_inbox_updates on public.personal_inbox_updates;
create policy own_inbox_updates on public.personal_inbox_updates for select to authenticated
  using (account_id=auth.uid() and private.discussion_actor(team_id) is not null);
do $$begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime')
    and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime'
      and schemaname='public' and tablename='personal_inbox_updates') then
    alter publication supabase_realtime add table public.personal_inbox_updates;
  end if;
end$$;

-- Coalesce all changed entries for an account into one signal per statement.
create or replace function private.signal_personal_inbox()
returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  insert into personal_inbox_updates(team_id,account_id)
    select distinct team_id,account_id from changed_entries order by team_id,account_id
    on conflict (team_id,account_id) do update set version=personal_inbox_updates.version+1;
  return null;
end$$;
revoke all on function private.signal_personal_inbox() from public,anon,authenticated;
create or replace trigger signal_inbox_insert after insert on private.inbox_entries
  referencing new table as changed_entries for each statement execute function private.signal_personal_inbox();
create or replace trigger signal_inbox_update after update on private.inbox_entries
  referencing new table as changed_entries for each statement execute function private.signal_personal_inbox();

-- Group and activity receipts are only created for a real message accessible
-- to this account. Never let a supplied id subscribe a user to another room.
create or replace function private.read_inbox_messages(t bigint, account uuid, me bigint, seen text[])
returns void language sql set search_path=pg_catalog,public,pg_temp as $$
  insert into private.inbox_entries(team_id,account_id,recipient,event_id,kind,requirement_id,session_id,message_id,read_at)
  select t,account,me,m.event_id,m.kind,s.requirement_id,s.id,m.message_id,now()
  from collab_sessions s
  cross join lateral (
    select 'group:'||s.id||':'||r.id event_id, 'group' kind, r.id::text message_id
    from private.collab_room_messages r where r.team_id=t and r.session_id=s.id and me=any(r.recipients)
      and 'group:'||s.id||':'||r.id=any(seen)
    union all
    select 'activity:'||s.id||':'||(v->>'id'),'activity',v->>'id'
    from jsonb_array_elements(s.snapshot->'messages') v
    where 'activity:'||s.id||':'||(v->>'id')=any(seen)
  ) m
  where s.team_id=t and s.id in (select split_part(id,':',2) from unnest(seen) id)
    and exists(select 1 from private.room_people(t,s.id,s.snapshot) where actor_id=me and human)
  on conflict do nothing
$$;
revoke all on function private.read_inbox_messages(bigint,uuid,bigint,text[]) from public,anon,authenticated;

create or replace function public.personal_inbox(t bigint, account uuid, seen text[] default null,
    before_seq bigint default null, page_size int default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare me bigint; result jsonb;
begin
  if account is null or account is distinct from auth.uid() or not private.is_team_member(t)
    then raise exception '无权访问消息' using errcode='42501'; end if;
  me:=private.discussion_actor(t);
  if page_size is not null and page_size not between 1 and 1000 then raise exception '分页大小无效'; end if;
  if cardinality(seen)>0 then
    if me is null then raise exception '无权更新收件箱' using errcode='42501'; end if;
    if exists(select 1 from unnest(seen) id where id like 'activity:%' or id like 'group:%') then
      perform private.read_inbox_messages(t,account,me,seen);
    end if;
    update private.inbox_entries set read_at=now()
      where team_id=t and account_id=account and recipient=me and event_id=any(seen) and read_at is null;
  end if;

  -- Resolve membership once per relevant session. A former room member must
  -- not receive an old task, its read receipt or even a count for the room.
  with mine as materialized (
    select * from private.inbox_entries where team_id=t and account_id=account and recipient=me
  ), member_sessions as materialized (
    select s.id from collab_sessions s where s.team_id=t and s.id in (select session_id from mine)
      and exists(select 1 from private.room_people(t,s.id,s.snapshot) where actor_id=me and human)
  ), visible as materialized (
    select * from mine where kind='handoff' or session_id in (select id from member_sessions)
  ), reviews as (
    select * from visible where kind in ('gate','result','handoff')
  ), page as (
    select * from reviews where before_seq is null or seq<before_seq order by seq desc limit page_size
  )
  select jsonb_build_object(
    'events',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',event_id,'kind',kind,'requirementId',requirement_id,'sessionId',session_id,'messageId',message_id,
      'actorId',actor_id,'revision',revision,'status',status,'outcome',outcome,
      'createdAt',created_at,'readAt',read_at)) order by seq desc) from page),'[]'),
    'readIds',coalesce((select jsonb_agg(event_id order by seq desc) from visible where read_at is not null),'[]'),
    'total',(select count(*) from reviews),
    'unread',(select count(*) from reviews where read_at is null),
    'nextBeforeSeq',case when exists(select 1 from reviews where seq<(select min(seq) from page))
      then (select min(seq) from page) end
  ) into result;

  if exists(select 1 from unnest(seen) id where id is null or not (result->'readIds' ? id))
    then raise exception '消息已失效，请刷新后重试'; end if;
  return result;
end$$;
revoke all on function public.personal_inbox(bigint,uuid,text[],bigint,int) from public,anon;
grant execute on function public.personal_inbox(bigint,uuid,text[],bigint,int) to authenticated;
