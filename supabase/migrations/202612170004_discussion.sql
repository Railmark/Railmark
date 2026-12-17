create table public.requirement_comments(
 seq bigint generated always as identity primary key,
 team_id bigint not null, requirement_id bigint not null, id uuid not null,
 author_id bigint not null, author_name text not null, created_at timestamptz not null default clock_timestamp(),
 body text not null check (body ~ '[^[:space:]]' and char_length(body)<=8000),
 reply_to uuid, root_id uuid not null, mentions bigint[] not null default '{}',
 unique(team_id,requirement_id,id), unique(team_id,id),
 foreign key(team_id,requirement_id,reply_to) references public.requirement_comments(team_id,requirement_id,id),
 foreign key(team_id,requirement_id,root_id) references public.requirement_comments(team_id,requirement_id,id),
 foreign key(team_id,requirement_id) references public.requirements(team_id,id),
 foreign key(team_id,author_id) references public.team_actors(team_id,id));
create index discussion_order on public.requirement_comments(team_id,requirement_id,seq);
alter table public.requirement_comments enable row level security;
revoke all on public.requirement_comments from public,anon,authenticated;
grant select on public.requirement_comments to authenticated;

create function private.discussion_actor(t bigint) returns bigint
language sql stable security definer set search_path=pg_catalog,public as $$
 select a.id from team_actors a join team_members m using(team_id,user_id)
 where a.team_id=t and a.user_id=auth.uid() and a.enabled and a.kind='human'
$$;
revoke all on function private.discussion_actor(bigint) from public;
grant execute on function private.discussion_actor(bigint) to authenticated;
create policy read_comments on public.requirement_comments for select to authenticated
 using(private.discussion_actor(team_id) is not null);

create function public.discussion(t bigint,account uuid,r bigint,c jsonb default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare me bigint; item requirements; prior requirement_comments;
 target uuid:=(c->>'replyTo')::uuid; root uuid; recipients bigint[];
 cid uuid:=(c->>'id')::uuid; content text:=trim(c->>'body');
begin
 if account is distinct from auth.uid() then raise exception '账号已切换' using errcode='42501'; end if;
 -- Serialize with release and departure, without advancing the workspace revision.
 if c is not null then perform 1 from teams where id=t for share; end if;
 me:=private.discussion_actor(t);
 select * into item from requirements where team_id=t and id=r;
 if me is null then raise exception '无权访问讨论' using errcode='42501'; end if;
 if item.id is null then raise exception '讨论不可用'; end if;
 if c is not null then
  perform 1 from requirements where team_id=t and id=r for update;
  select coalesce(array_agg(distinct x::bigint order by x::bigint),'{}') into recipients
   from jsonb_array_elements_text(coalesce(c->'mentions','[]')) x;
  select * into prior from requirement_comments where team_id=t and requirement_id=r and id=cid;
  if found then
   if prior.author_id<>me or prior.body is distinct from content or prior.reply_to is distinct from target or prior.mentions<>recipients then raise exception '评论编号已使用'; end if;
  else
   if item.state='canceled' or exists(select 1 from requirements where team_id=t and id=item.parent_id and state='canceled')
    then raise exception '需求已取消'; end if;
   if item.version_id is not null then perform private.check_open(t,item.version_id); end if;
   if target is not null then
    select root_id into strict root from requirement_comments where team_id=t and requirement_id=r and id=target;
   end if;
   if exists(select 1 from unnest(recipients) a where not private.valid_actor(t,a,true))
    then raise exception '提及的成员不可用，请重新选择'; end if;
   insert into requirement_comments(team_id,requirement_id,id,author_id,author_name,body,reply_to,root_id,mentions)
    select t,r,cid,me,display_name,content,target,coalesce(root,cid),recipients from team_actors where team_id=t and id=me;
  end if;
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',id,'requirementId',r,'authorId',author_id,
   'rootId',root_id,'replyTo',reply_to,'mentions',mentions,'authorName',author_name,'body',body,'createdAt',created_at) order by seq)
   from requirement_comments where team_id=t and requirement_id=r),'[]');
end $$;
revoke all on function public.discussion(bigint,uuid,bigint,jsonb) from public,anon;
grant execute on function public.discussion(bigint,uuid,bigint,jsonb) to authenticated;
alter publication supabase_realtime add table public.requirement_comments;
