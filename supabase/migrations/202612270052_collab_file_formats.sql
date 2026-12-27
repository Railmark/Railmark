create or replace function public.collab_file(p_team bigint,p_actor bigint,p_session text,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
  me bigint := private.discussion_actor(p_team);
  sid uuid := (p_data->>'id')::uuid;
  s public.collab_sessions;
  file private.collab_room_files;
  info jsonb := p_data->'attachment';
  supported_formats constant text[] := array[
    'png','jpg','jpeg','webp','pdf','docx','xlsx','pptx',
    'txt','md','csv','tsv','markdown','mdx','js','ts','tsx','jsx','mjs','cjs','mts','cts',
    'vue','svelte','html','htm','css','scss','sass','less','json','jsonc','yaml','yml','toml','xml','sql',
    'py','go','java','kt','kts','rs','c','cpp','h','hpp','cs','swift','rb','php','sh','bash','zsh','ps1',
    'lua','dart','scala','groovy','r','pl','ex','exs','erl','hs','zig','fs','fsx','clj','sol','graphql',
    'gql','ini','conf','properties','log','rst','tex','gradle','proto'
  ];
  bytes bytea;
  content_text text;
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
    or info->>'name' ~ '[[:cntrl:]/\\]' or coalesce(info->>'format','') <> all(supported_formats)
    or right(lower(info->>'name'),length(info->>'format')+1)<>'.'||(info->>'format') or jsonb_typeof(p_data->'content') is distinct from 'string'
    or length(p_data->>'content')>2796204 then raise exception '[INVALID_FILE] 附件格式不支持或内容超出限制'; end if;
  perform private.workflow_resolve_access(p_team,'req:'||s.requirement_id,true);
  perform private.workflow_scan_safe(info);
  begin
    bytes := decode(p_data->>'content','base64');
  exception when invalid_parameter_value then
    raise exception '[INVALID_FILE] 附件格式不支持或内容超出限制';
  end;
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
  -- Match TextDecoder's UTF-8 BOM handling and JavaScript's UTF-16 length.
  if info->>'format' not in ('png','jpg','jpeg','webp','pdf','docx','xlsx','pptx') then
    begin
      content_text := convert_from(bytes,'UTF8');
    exception when character_not_in_repertoire then
      raise exception '[INVALID_FILE] 附件格式不支持或内容超出限制';
    end;
    if left(content_text,1)=chr(65279) then content_text := substr(content_text,2); end if;
    if length(content_text)>100000
      or content_text ~ U&'[\0001-\0008\000B\000C\000E-\001F\007F-\009F]'
      or content_text !~ U&'[^\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]'
      or length(regexp_replace(content_text,U&'[\+010000-\+10FFFF]','&&','g'))>100000 then
      raise exception '[INVALID_FILE] 附件格式不支持或内容超出限制';
    end if;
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
