-- A room response carries metadata only. File bytes are never included in
-- session snapshots, realtime notifications, or public storage URLs.
alter table private.collab_room_messages add column stage_id text;
create table private.collab_room_files (
  team_id bigint, session_id text, id uuid, metadata jsonb not null,
  content bytea not null check (octet_length(content) between 1 and 2097152),
  primary key(team_id,session_id,id),
  foreign key(team_id,session_id,id) references private.collab_room_messages(team_id,session_id,id) on delete cascade
);
revoke all on private.collab_room_files from public,anon,authenticated;

create function private.collab_room_stage()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
  select snapshot->'stages'->((snapshot->>'stageIndex')::int)->>'id' into new.stage_id
    from public.collab_sessions where team_id=new.team_id and id=new.session_id;
  return new;
end$$;
revoke all on function private.collab_room_stage() from public,anon,authenticated;
create trigger collab_room_stage before insert on private.collab_room_messages
  for each row execute function private.collab_room_stage();

alter function private.room_view(bigint,bigint,text,jsonb) rename to room_view_before_files;
create function private.room_view(t bigint, me bigint, sid text, snapshot jsonb)
returns jsonb language sql stable set search_path=pg_catalog as $$
  with current_room as (select private.room_view_before_files(t,me,sid,snapshot) as room)
  select jsonb_set(room,'{messages}',coalesce((select jsonb_agg(m.value ||
    jsonb_strip_nulls(jsonb_build_object('stageId',r.stage_id,'attachment',f.metadata)) order by m.n)
    from jsonb_array_elements(room->'messages') with ordinality m(value,n)
    join private.collab_room_messages r on r.team_id=t and r.session_id=sid and r.id::text=m.value->>'id'
    left join private.collab_room_files f using(team_id,session_id,id)),'[]')) from current_room
$$;
revoke all on function private.room_view(bigint,bigint,text,jsonb) from public,anon,authenticated;

create function public.collab_file(p_team bigint,p_actor bigint,p_session text,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
  me bigint := private.discussion_actor(p_team);
  sid uuid := (p_data->>'id')::uuid;
  s public.collab_sessions;
  file private.collab_room_files;
  info jsonb := p_data->'attachment';
  bytes bytea;
  next_seq bigint;
  recipients bigint[];
begin
  if me is null or me is distinct from p_actor or sid is null then
    raise exception '[ROOM_DENIED] 仅群成员可访问附件' using errcode='42501';
  end if;
  if p_action='send' then
    perform 1 from public.teams where id=p_team for share;
    select * into s from public.collab_sessions where team_id=p_team and id=p_session for update;
  else
    select * into s from public.collab_sessions where team_id=p_team and id=p_session;
  end if;
  if s.id is null or not exists(select 1 from private.room_people(p_team,p_session,s.snapshot) r
    where r.actor_id=me and r.human) then
    raise exception '[ROOM_DENIED] 仅群成员可访问附件' using errcode='42501';
  end if;
  select * into file from private.collab_room_files where team_id=p_team and session_id=p_session and id=sid;
  if p_action='read' then
    if file.id is null then raise exception '[FILE_NOT_FOUND] 附件不存在'; end if;
    return to_jsonb(encode(file.content,'base64'));
  end if;
  if p_action is distinct from 'send' or p_data-array['id','attachment','content']<>'{}'
    or jsonb_typeof(info) is distinct from 'object' or info-array['name','format','size']<>'{}'
    or jsonb_typeof(info->'name') is distinct from 'string' or length(info->>'name')>120
    or info->>'name' ~ '[[:cntrl:]/\\]' or coalesce(info->>'format','') not in ('png','jpg','jpeg','webp','pdf','txt','md','csv','tsv','docx','xlsx','pptx')
    or right(lower(info->>'name'),length(info->>'format')+1)<>'.'||(info->>'format') or jsonb_typeof(p_data->'content') is distinct from 'string'
    or length(p_data->>'content')>2796204 then raise exception '[INVALID_FILE] 附件格式不支持或内容超出限制'; end if;
  perform private.workflow_resolve_access(p_team,'req:'||s.requirement_id,true);
  perform private.workflow_scan_safe(info);
  bytes := decode(p_data->>'content','base64');
  if octet_length(bytes) not between 1 and 2097152 or to_jsonb(octet_length(bytes)) is distinct from info->'size'
    or (info->>'format'='pdf' and substring(bytes,1,5)<>convert_to('%PDF-','UTF8'))
    or (info->>'format' in ('docx','xlsx','pptx') and substring(bytes,1,4)<>decode('504b0304','hex'))
    or (info->>'format'='png' and substring(bytes,1,8)<>decode('89504e470d0a1a0a','hex'))
    or (info->>'format' in ('jpeg','jpg') and substring(bytes,1,3)<>decode('ffd8ff','hex'))
    or (info->>'format'='webp' and (substring(bytes,1,4)<>convert_to('RIFF','UTF8') or substring(bytes,9,4)<>convert_to('WEBP','UTF8'))) then
    raise exception '[INVALID_FILE] 附件格式不支持或内容超出限制';
  end if;
  if file.id is not null then
    if file.content<>bytes or file.metadata<>info or not exists(select 1 from private.collab_room_messages
      where team_id=p_team and session_id=p_session and id=sid and actor_id=me) then
      raise exception '[INVALID_FILE] 消息编号已使用';
    end if;
    return private.room_view(p_team,me,p_session,s.snapshot);
  end if;
  insert into public.collab_room_updates(team_id,session_id) values(p_team,p_session) on conflict do nothing;
  select version+1 into next_seq from public.collab_room_updates where team_id=p_team and session_id=p_session for update;
  if exists(select 1 from jsonb_array_elements(s.snapshot->'messages') m where m->>'id'=sid::text)
    or exists(select 1 from private.collab_room_messages where team_id=p_team and session_id=p_session and id=sid) then
    raise exception '[INVALID_FILE] 消息编号已使用';
  end if;
  select coalesce(array_agg(actor_id),'{}') into recipients from private.room_people(p_team,p_session,s.snapshot) where human;
  insert into private.collab_room_messages(team_id,session_id,seq,id,actor_id,kind,body,mentions,recipients)
    values(p_team,p_session,next_seq,sid,me,'file',info->>'name','{}',array_remove(recipients,me));
  insert into private.collab_room_files values(p_team,p_session,sid,info,bytes);
  update public.collab_room_updates set version=next_seq where team_id=p_team and session_id=p_session;
  return private.room_view(p_team,me,p_session,s.snapshot);
end$$;
revoke all on function public.collab_file(bigint,bigint,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.collab_file(bigint,bigint,text,text,jsonb) to authenticated;
