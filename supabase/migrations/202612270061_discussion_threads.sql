-- Discussion identity follows the authenticated account, even without a linked human seat.
alter table public.requirement_comments
 alter column author_id drop not null,
 add column author_user_id uuid,
 add column anchor jsonb,
 add column bot_mentions bigint[] not null default '{}',
 add column resolved_at timestamptz,
 add column resolutions jsonb not null default '[]';
update public.requirement_comments c set author_user_id=a.user_id
 from public.team_actors a where c.team_id=a.team_id and c.author_id=a.id and a.kind='human';
alter table public.requirement_comments add constraint comment_author_present
 check(author_user_id is not null or author_id is not null);
alter policy read_comments on public.requirement_comments using(private.is_team_member(team_id));

-- Keep old notifications. A member without a seat still receives replies to their own comments.
alter table public.discussion_notifications
 add column recipient_user_id uuid,
 drop constraint discussion_notifications_pkey,
 alter column recipient drop not null;
alter table public.discussion_notifications add column seq bigint generated always as identity primary key;
update public.discussion_notifications n set recipient_user_id=a.user_id
 from public.team_actors a where n.team_id=a.team_id and n.recipient=a.id;
create unique index discussion_notice_account on public.discussion_notifications(team_id,recipient_user_id,comment_id);
alter policy own_notices on public.discussion_notifications
 using(private.is_team_member(team_id) and recipient_user_id=auth.uid());

create or replace function private.notify_discussion() returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
 insert into discussion_notifications(team_id,recipient_user_id,recipient,comment_id)
 select distinct on (u) new.team_id,u,a.id,new.id from (
  select user_id as u from team_actors where team_id=new.team_id and id=any(new.mentions) and kind='human' and enabled
  union select author_user_id from requirement_comments where team_id=new.team_id and id=new.reply_to
 ) recipients join team_members m on m.team_id=new.team_id and m.user_id=u
 left join team_actors a on a.team_id=new.team_id and a.user_id=u and a.enabled and a.kind='human'
 where u is distinct from new.author_user_id;
 return new;
end $$;

create or replace function public.discussion_inbox(t bigint,account uuid,seen uuid[] default null) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if account is distinct from auth.uid() or not private.is_team_member(t)
 then raise exception '无权访问消息' using errcode='42501'; end if;
 if seen is not null then
  update discussion_notifications set read_at=now()
   where team_id=t and recipient_user_id=account and comment_id=any(seen) and read_at is null;
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'requirementId',c.requirement_id,
    'authorName',c.author_name,'authorId',coalesce(c.author_id,0),'createdAt',c.created_at,
    'mentioned',coalesce(n.recipient=any(c.mentions),false),'readAt',n.read_at,'excerpt',left(c.body,120)) order by c.seq desc)
   from discussion_notifications n join requirement_comments c on c.team_id=t and c.id=n.comment_id
   join requirements r on r.team_id=t and r.id=c.requirement_id
   where n.team_id=t and n.recipient_user_id=account),'[]');
end $$;

create or replace function public.discussion(t bigint,account uuid,r bigint,c jsonb default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare me bigint; item requirements; prior requirement_comments; my_name text; manager boolean;
 target uuid:=(c->>'replyTo')::uuid; root uuid; recipients bigint[]; bots bigint[]; quote jsonb:=c->'anchor';
 cid uuid:=(c->>'id')::uuid; content text:=trim(c->>'body'); done boolean; moment timestamptz;
begin
 if account is distinct from auth.uid() or not private.is_team_member(t)
 then raise exception '无权访问讨论' using errcode='42501'; end if;
 if c is not null then
  perform 1 from teams where id=t for share;
  perform 1 from team_members where team_id=t and user_id=account for share;
  if not found then raise exception '无权访问讨论' using errcode='42501'; end if;
  perform 1 from requirements where team_id=t and id=r for update;
 end if;
 select * into item from requirements where team_id=t and id=r;
 if item.id is null then raise exception '讨论不可用'; end if;
 me:=private.discussion_actor(t);
 manager:=private.is_team_admin(t) or coalesce(me=item.assignee_actor_id,false);
 if c is not null then
  select coalesce(a.display_name,'成员 #'||m.id) into strict my_name from team_members m
   left join team_actors a on a.team_id=m.team_id and a.id=me
   where m.team_id=t and m.user_id=account;
  select * into prior from requirement_comments where team_id=t and requirement_id=r and id=cid;
  if c?'resolved' then
   if not found or prior.reply_to is not null or jsonb_typeof(c->'resolved')<>'boolean'
     or not manager and prior.author_user_id is distinct from account
   then raise exception '无法更改此讨论的状态'; end if;
   done:=(c->>'resolved')::boolean;
   if done is distinct from (prior.resolved_at is not null) then
    moment:=clock_timestamp();
    update requirement_comments set resolved_at=case when done then moment end,
      resolutions=resolutions||jsonb_build_array(jsonb_build_object('at',moment,'by',my_name,'resolved',done))
     where team_id=t and requirement_id=r and id=cid;
   end if;
  else
   select coalesce(array_agg(distinct x::bigint order by x::bigint),'{}') into recipients
    from jsonb_array_elements_text(coalesce(c->'mentions','[]')) x;
   select coalesce(array_agg(distinct x::bigint order by x::bigint),'{}') into bots
    from jsonb_array_elements_text(coalesce(c->'botMentions','[]')) x;
   if prior.id is not null then
    if prior.author_user_id is distinct from account or prior.body is distinct from content or prior.reply_to is distinct from target
      or prior.mentions<>recipients or prior.bot_mentions<>bots or prior.anchor is distinct from quote
    then raise exception '评论编号已使用'; end if;
   else
    if target is not null then
     select root_id into strict root from requirement_comments where team_id=t and requirement_id=r and id=target;
    end if;
    if exists(select 1 from unnest(recipients) a where not private.valid_actor(t,a,true))
     or exists(select 1 from unnest(bots) b where not exists(
      select 1 from team_actors where team_id=t and id=b and kind='bot' and enabled))
     then raise exception '提及的成员不可用，请重新选择'; end if;
    if quote is not null then
     if target is not null or jsonb_typeof(quote)<>'array' or jsonb_array_length(quote) not between 1 and 128
       or length(quote::text)>128000 or (select sum(length(x->>'text')) from jsonb_array_elements(quote) x)>16000
       or exists(select 1 from jsonb_array_elements(quote) x where
         not (x ?& array['blockId','text','start','before','after'])
         or jsonb_typeof(x->'text')<>'string' or trim(x->>'text')='' or jsonb_typeof(x->'blockId')<>'string'
         or jsonb_typeof(x->'before')<>'string' or jsonb_typeof(x->'after')<>'string'
         or jsonb_typeof(x->'start')<>'number' or (x->>'start')!~'^[0-9]{1,9}$'
         or length(x->>'blockId')>128 or length(x->>'before')>96 or length(x->>'after')>96)
     then raise exception '请选择较短的原文后再评论'; end if;
    end if;
    insert into requirement_comments(team_id,requirement_id,id,author_id,author_user_id,author_name,body,reply_to,root_id,mentions,bot_mentions,anchor)
     values(t,r,cid,me,account,my_name,content,target,coalesce(root,cid),recipients,bots,quote);
   end if;
  end if;
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'requirementId',r,'authorId',coalesce(d.author_id,0),
   'rootId',d.root_id,'replyTo',d.reply_to,'mentions',d.mentions,'authorName',d.author_name,'body',d.body,'createdAt',d.created_at,
   'anchor',d.anchor,'resolvedAt',d.resolved_at,'resolutions',d.resolutions,'botMentions',d.bot_mentions,
   'authorKind',coalesce(a.kind,'human'),'mine',coalesce(d.author_user_id=account,false),
   'canResolve',d.reply_to is null and (manager or coalesce(d.author_user_id=account,false))) order by d.seq)
   from requirement_comments d left join team_actors a on a.team_id=d.team_id and a.id=d.author_id
   where d.team_id=t and d.requirement_id=r),'[]');
end $$;
