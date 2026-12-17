create table public.discussion_notifications(
 team_id bigint not null, recipient bigint not null, comment_id uuid not null, read_at timestamptz,
 primary key(team_id,recipient,comment_id),
 foreign key(team_id,comment_id) references public.requirement_comments(team_id,id),
 foreign key(team_id,recipient) references public.team_actors(team_id,id));
alter table public.discussion_notifications enable row level security;
revoke all on public.discussion_notifications from public,anon,authenticated;
grant select on public.discussion_notifications to authenticated;
create policy own_notices on public.discussion_notifications for select to authenticated
 using(private.discussion_actor(team_id)=recipient);

create function private.notify_discussion() returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
 insert into discussion_notifications(team_id,recipient,comment_id)
 select new.team_id,a,new.id from (
  select unnest(new.mentions) as a union
  select author_id from requirement_comments where team_id=new.team_id and id=new.reply_to
 ) recipients where a<>new.author_id and private.valid_actor(new.team_id,a,true);
 return new;
end $$;
create trigger notify_discussion after insert on public.requirement_comments
 for each row execute function private.notify_discussion();

create function public.discussion_inbox(t bigint,account uuid,seen uuid[] default null) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare me bigint:=private.discussion_actor(t);
begin
 if me is null or account is distinct from auth.uid() then raise exception '无权访问消息' using errcode='42501'; end if;
 if seen is not null then
  update discussion_notifications set read_at=now()
   where team_id=t and recipient=me and comment_id=any(seen) and read_at is null;
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'requirementId',c.requirement_id,
    'authorName',c.author_name,'authorId',c.author_id,'createdAt',c.created_at,
    'mentioned',me=any(c.mentions),'readAt',n.read_at,'excerpt',left(c.body,120)) order by c.seq desc)
   from discussion_notifications n join requirement_comments c on c.team_id=t and c.id=n.comment_id
   join requirements r on r.team_id=t and r.id=c.requirement_id
   where n.team_id=t and n.recipient=me),'[]');
end $$;
revoke all on function public.discussion_inbox(bigint,uuid,uuid[]),private.notify_discussion() from public,anon;
grant execute on function public.discussion_inbox(bigint,uuid,uuid[]) to authenticated;
alter publication supabase_realtime add table public.discussion_notifications;
