begin;
set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  token text := gen_random_uuid()::text;
  sid text := 'files';
  s jsonb := '{"id":"files","revision":0,"requirementId":1,"name":"附件","status":"running","stageIndex":0,
    "stages":[{"id":"expert","title":"检查","slot":"custom","actorId":2,"inputs":[]}],
    "messages":[],"docs":[],"comments":[],"assets":[],"creatorActorId":1}';
  data jsonb := '{"id":"c81668cc-e75f-4767-8744-5bb6a8b43f2a","attachment":{"name":"guard.txt","size":5,"format":"txt"},"content":"aGVsbG8="}';
  room jsonb;
  sample jsonb;
  extension text;
  payload bytea;
  note jsonb := '{"type":"human","actorId":1,"stageIndex":0,"id":"grant","text":"hello","createdAt":"2026-12-27T00:00:00Z"}';
  grant_info jsonb := '{"kind":"grant","targetId":2,"roomId":"c81668cc-e75f-4767-8744-5bb6a8b43f2a","authorId":1,"name":"guard.txt","seq":1,"revision":1}';
  next jsonb;
begin
  insert into team_workflows(team_id,name) values(1,'附件');
  s := s || jsonb_build_object('workflowId',(select max(id) from team_workflows where team_id=1 and enabled),
    'workflowSnapshot',jsonb_build_object('name','附件','version',repeat('a',64),'targetDigest',repeat('b',64),
      'skipped','[]'::jsonb,'skippedIds','[]'::jsonb,'cloud',true,
      'risk','{"level":2,"reasons":[],"multi":false,"policy":{"workflow":"light","parallel":false,"experts":[]}}'::jsonb));
  perform collab_ledger(1,1,'save',sid,0,s,'');
  begin
    perform collab_file(1,1,sid,'send',jsonb_set(data,'{attachment,size}','4'));
    raise exception 'size spoofed';
  exception when others then if sqlerrm not like '[INVALID_FILE]%' then raise; end if; end;
  perform collab_file(1,1,sid,'send',data);
  room := collab_file(1,1,sid,'send',data);
  if jsonb_array_length(room->'messages')<>1 or room#>'{messages,0,attachment}' is distinct from data->'attachment'
    or room#>>'{messages,0,stageId}' is distinct from 'expert' or room::text like '%aGVsbG8=%' then raise exception 'invalid metadata'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
  begin
    perform collab_file(1,5,sid,'read',data);
    raise exception 'non-member downloaded file';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
  perform collab_room(1,1,sid,'invite','{"actorId":5}');
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
  if collab_file(1,5,sid,'read',data) is distinct from data->'content' then raise exception 'file missing'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
  perform collab_ledger(1,1,'acquire',sid,1,null,token);
  grant_info := grant_info||jsonb_build_object('requirementRevision',(select revision from requirements where id=1));
  next := s||jsonb_build_object('revision',1,'messages',jsonb_build_array(note||jsonb_build_object('intervention',grant_info)));
  begin
    perform collab_ledger(1,1,'save',sid,1,jsonb_set(next,'{messages,0,intervention,targetId}','3'),token);
    raise exception 'invalid target';
  exception when others then if sqlerrm not like '[INVALID_INTERVENTION]%' then raise; end if; end;
  perform collab_ledger(1,1,'save',sid,1,next,token);
  next := jsonb_set(next||'{"revision":2}','{messages}',next->'messages'||(note||'{"id":"revoke","text":"guard.txt"}'||
    jsonb_build_object('intervention',grant_info||'{"kind":"revoke","revision":2}')));
  perform collab_ledger(1,1,'save',sid,2,next,token);

  foreach extension in array array['md','markdown','tsx','java','gradle','proto','yaml','jsonc','sh','sql'] loop
    payload := convert_to(E'中文\r\n\t# 示例','UTF8');
    sample := jsonb_build_object('id',gen_random_uuid(),'content',encode(payload,'base64'),
      'attachment',jsonb_build_object('name','Example.'||upper(extension),'format',extension,'size',octet_length(payload)));
    room := collab_file(1,1,sid,'send',sample);
    if room#>'{messages,-1,attachment}' is distinct from sample->'attachment'
      or collab_file(1,1,sid,'send',sample) is distinct from room
      or collab_file(1,1,sid,'read',sample) is distinct from sample->'content' then
      raise exception 'file round trip failed for %', extension;
    end if;
  end loop;
  sample := jsonb_set(sample,'{id}',to_jsonb(gen_random_uuid()));
  payload := convert_to(chr(65279)||repeat('😀',50000),'UTF8');
  sample := jsonb_set(jsonb_set(sample,'{content}',to_jsonb(encode(payload,'base64'))),
    '{attachment,size}',to_jsonb(octet_length(payload)));
  perform collab_file(1,1,sid,'send',sample);

  sample := jsonb_set(sample,'{id}',to_jsonb(gen_random_uuid()));
  foreach payload in array array[decode('c328','hex'),decode('410042','hex'),decode('410142','hex'),
    decode('417f42','hex'),decode('41c28542','hex'),convert_to(E' \n\t'||chr(65279),'UTF8'),
    convert_to(repeat('a',100001),'UTF8'),convert_to(repeat('😀',50000)||'a','UTF8')] loop
    sample := jsonb_set(jsonb_set(sample,'{content}',to_jsonb(encode(payload,'base64'))),
      '{attachment,size}',to_jsonb(octet_length(payload)));
    begin
      perform collab_file(1,1,sid,'send',sample);
      raise exception 'invalid text accepted';
    exception when others then if sqlerrm not like '[INVALID_FILE]%' then raise; end if; end;
  end loop;
  sample := jsonb_set(data,'{id}',to_jsonb(gen_random_uuid()));
  foreach sample in array array[
    sample||'{"attachment":{"name":"guard.exe","format":"exe","size":5}}',
    sample||'{"attachment":{"name":"guard.ts","format":"js","size":5}}',
    sample||'{"attachment":{"name":"guard.png","format":"png","size":5}}',
    sample||'{"content":"!!!"}'
  ] loop
    begin
      perform collab_file(1,1,sid,'send',sample);
      raise exception 'invalid attachment accepted';
    exception when others then if sqlerrm not like '[INVALID_FILE]%' then raise; end if; end;
  end loop;
end$$;
rollback;
