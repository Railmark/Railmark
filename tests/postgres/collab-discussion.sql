set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  s jsonb := '{"id":"discussion","revision":0,"requirementId":1,"name":"讨论","status":"running","stageIndex":0,
    "stages":[{"title":"主持","slot":"clarifier","actorId":2},{"title":"研发","slot":"coder","actorId":3},
      {"title":"测试","slot":"tester","actorId":4}],"messages":[],"docs":[],"comments":[],"assets":[]}';
  token text := gen_random_uuid()::text;
  invalid jsonb;
  card jsonb := '{"id":"q","type":"question","actorId":2,"stageIndex":0,"text":"范围","questionDocId":"v1",
    "questions":[{"id":"x","question":"范围","options":["内","外"]},{"id":"y","question":"城市","dependsOn":["x"],
    "when":{"id":"x","option":"内"}},{"id":"z","question":"日期","dependsOn":["x"]},
    {"id":"city","question":"区","dependsOn":["y"]}]}';
  reply jsonb := '{"id":"a","type":"human","actorId":1,"stageIndex":0,"text":"外","answerTo":"q","answers":[{"id":"x","answer":"外"}]}';
  opening jsonb := '{"id":"ask","type":"human","actorId":1,"stageIndex":0,"text":"咨询","consultationId":"ask","recipients":[1],"referenceId":"draft"}';
  plan jsonb := '{"id":"p","type":"plan","actorId":3,"stageIndex":1,"text":"核对","consultationId":"ask"}';
  summary jsonb := '{"id":"r","type":"summary","actorId":3,"stageIndex":1,"text":"结论","consultationId":"ask","unverifiedItems":[]}';
begin
  perform collab_ledger(1,1,'save','discussion',0,s,'');
  perform collab_ledger(1,1,'acquire','discussion',1,null,token);
  s := s || '{"revision":1,"status":"blocked","gate":{"id":"q","kind":"question","ownerActorId":1,"reason":"范围"},
    "docs":[{"id":"v1","actorId":2,"kind":"requirement","version":1,"markdown":"需求"}],
    "messages":[{"id":"draft","type":"summary","actorId":2,"stageIndex":0,"text":"草案","docId":"v1","unverifiedItems":[]}]}';
  foreach invalid in array array[card || '{"questionDocId":"old"}',card || '{"type":"summary","unverifiedItems":[]}',
    jsonb_set(card,'{questions,0,dependsOn}','["z"]'),jsonb_set(card,'{questions,2,id}','"x"')] loop
    begin
      perform collab_ledger(1,1,'save','discussion',1,jsonb_set(s,'{messages}',s->'messages'||invalid),token);
      raise exception 'invalid question accepted';
    exception when others then if sqlerrm not like '[INVALID_QUESTIONS]%' then raise; end if; end;
  end loop;
  s := jsonb_set(s,'{messages}',s->'messages'||card);
  perform collab_ledger(1,1,'save','discussion',1,s,token);
  s := s || '{"revision":2}';
  foreach invalid in array array[opening || '{"recipients":[3]}', opening || '{"referenceId":"q"}',
    opening || '{"recipients":[1,1]}',opening || '{"docId":"v1"}'] loop
    begin
      perform collab_ledger(1,1,'save','discussion',2,jsonb_set(s,'{messages}',s->'messages'||invalid),token);
      raise exception 'invalid consultation accepted';
    exception when others then if sqlerrm not like '[INVALID_CONSULTATION]%' then raise; end if; end;
  end loop;
  s := jsonb_set(s,'{messages}',s->'messages'||opening);
  perform collab_ledger(1,1,'save','discussion',2,s,token);
  s := s || '{"revision":3}';
  begin
    perform collab_ledger(1,1,'save','discussion',3,jsonb_set(s,'{messages}',s->'messages'||(plan||'{"actorId":4,"stageIndex":2}')),token);
    raise exception 'uninvited bot accepted';
  exception when others then if sqlerrm not like '[INVALID_CONSULTATION]%' then raise; end if; end;
  s := jsonb_set(s,'{messages}',s->'messages'||plan);
  perform collab_ledger(1,1,'save','discussion',3,s,token);
  s := s || '{"revision":4}';
  foreach invalid in array array[summary || '{"docId":"v1"}',summary || '{"reviewedDocId":"v1"}',
    summary || '{"batchEnd":true}', summary || '{"contractApproval":"shared"}'] loop
    begin
      perform collab_ledger(1,1,'save','discussion',4,jsonb_set(s,'{messages}',s->'messages'||invalid),token);
      raise exception 'consultation used as evidence';
    exception when others then if sqlerrm not like '[INVALID_%' then raise; end if; end;
  end loop;
  s := jsonb_set(s,'{messages}',s->'messages'||summary);
  begin
    perform collab_ledger(1,1,'save','discussion',4,(s-'gate')||'{"status":"running"}',token);
    raise exception 'consultation unlocked gate';
  exception when others then if sqlerrm not like '[INVALID_CONSULTATION]%' then raise; end if; end;
  perform collab_ledger(1,1,'save','discussion',4,s,token);
  perform collab_ledger(1,1,'release','discussion',0,null,token);
  s := s || '{"revision":5}';
  begin
    perform collab_ledger(1,1,'save','discussion',5,jsonb_set(s,'{messages}',s->'messages'||reply),'');
    raise exception 'unleased answer accepted';
  exception when others then if sqlerrm not like '[INVALID_ANSWERS]%' then raise; end if; end;
  perform collab_ledger(1,1,'acquire','discussion',5,null,token);
  -- Keep the gate locked in both cases. A premature answer must fail on its own.
  begin
    invalid := reply || '{"answers":[{"id":"z","answer":"今天"}]}';
    perform collab_ledger(1,1,'save','discussion',5,jsonb_set(s,'{messages}',s->'messages'||invalid),token);
    raise exception 'dependency bypassed';
  exception when others then if sqlerrm not like '[INVALID_ANSWERS] 答复无效或重复' then raise; end if; end;
  foreach invalid in array array[reply || '{"answerTo":"old"}',reply || '{"answers":[{"id":"bad","answer":"外"}]}',
    reply || '{"answers":[{"id":"x","answer":" "}] }'] loop
    begin
      perform collab_ledger(1,1,'save','discussion',5,jsonb_set(s,'{messages}',s->'messages'||invalid),token);
      raise exception 'bad answer accepted';
    exception when others then if sqlerrm not like '[INVALID_ANSWERS]%' then raise; end if; end;
  end loop;
  s := jsonb_set(s,'{messages}',s->'messages'||reply);
  begin
    perform collab_ledger(1,1,'save','discussion',5,(s-'gate')||'{"status":"running"}',token);
    raise exception 'partial answers unlocked gate';
  exception when others then if sqlerrm not like '[INVALID_ANSWERS]%' then raise; end if; end;
  perform collab_ledger(1,1,'save','discussion',5,s,token);
  s := s || '{"revision":6}';
  begin
    invalid := reply || '{"id":"skipped","answers":[{"id":"y","answer":"深圳"}]}';
    perform collab_ledger(1,1,'save','discussion',6,jsonb_set(s,'{messages}',s->'messages'||invalid),token);
    raise exception 'skipped branch accepted';
  exception when others then if sqlerrm not like '[INVALID_ANSWERS] 题单状态与答复不一致' then raise; end if; end;
  begin
    perform collab_ledger(1,1,'save','discussion',6,jsonb_set(s,'{messages}',s->'messages'||(reply||'{"id":"duplicate"}')),token);
    raise exception 'duplicate answer accepted';
  exception when others then if sqlerrm not like '[INVALID_ANSWERS]%' then raise; end if; end;
  reply := reply || '{"id":"finish","answers":[{"id":"z","answer":"今天"}]}';
  s := jsonb_set((s-'gate')||'{"status":"running"}','{messages}',s->'messages'||reply);
  perform collab_ledger(1,1,'save','discussion',6,s,token);
  s := jsonb_set(s||'{"revision":7,"stageIndex":1}','{messages}',s->'messages'||'{"id":"done","type":"summary",
    "stageIndex":0,"actorId":2,"text":"已核对","unverifiedItems":[],"batchEnd":true}');
  perform collab_ledger(1,1,'save','discussion',7,s,token);
  perform collab_ledger(1,1,'release','discussion',0,null,token);
end$$;

-- A host consultation interrupts a two-recipient consultation without advancing the workflow.
do $$
declare
  s jsonb := '{"id":"resume","revision":0,"requirementId":1,"name":"分批咨询","status":"running","stageIndex":0,
    "stages":[{"title":"主持","slot":"clarifier","actorId":2},{"title":"研发","slot":"coder","actorId":3},
      {"title":"测试","slot":"tester","actorId":4}],"messages":[],"docs":[],"comments":[],"assets":[]}';
  token text := gen_random_uuid()::text;
  turn jsonb;
  test_plan jsonb := '{"id":"test","type":"plan","actorId":4,"stageIndex":2,"text":"验证","consultationId":"ask"}';
  test_result jsonb := '{"id":"result","type":"summary","actorId":4,"stageIndex":2,"text":"结论","consultationId":"ask","unverifiedItems":[]}';
  rev int := 0;
begin
  perform collab_ledger(1,1,'save','resume',rev,s,'');
  foreach turn in array array[
    '{"id":"ask","type":"human","actorId":1,"stageIndex":0,"text":"@研发 @测试","consultationId":"ask","recipients":[1,2]}'::jsonb,
    '{"id":"dev","type":"plan","actorId":3,"stageIndex":1,"text":"研发","consultationId":"ask"}',
    '{"id":"opinion","type":"summary","actorId":3,"stageIndex":1,"text":"意见","consultationId":"ask","unverifiedItems":[]}',
    '{"id":"verify","type":"human","actorId":1,"stageIndex":0,"text":"主持核对","consultationId":"verify","recipients":[0],"referenceId":"opinion"}',
    '{"id":"host","type":"plan","actorId":2,"stageIndex":0,"text":"核对","consultationId":"verify"}',
    '{"id":"check","type":"summary","actorId":2,"stageIndex":0,"text":"结论","consultationId":"verify","unverifiedItems":[]}',
    test_plan, test_result
  ] loop
    rev := rev + 1;
    perform collab_ledger(1,1,'acquire','resume',rev,null,token);
    s := s || jsonb_build_object('revision',rev);
    if turn->>'id'='check' then
      begin
        perform collab_ledger(1,1,'save','resume',rev,jsonb_set(s,'{messages}',s->'messages'||test_result),token);
        raise exception 'result used plan from a different consultation';
      exception when others then if sqlerrm not like '[INVALID_CONSULTATION]%' then raise; end if; end;
    end if;
    if turn=test_plan then
      begin
        perform collab_ledger(1,1,'save','resume',rev,jsonb_set(s,'{messages}',s->'messages'||test_result),token);
        raise exception 'summary without matching plan accepted';
      exception when others then if sqlerrm not like '[INVALID_CONSULTATION]%' then raise; end if; end;
    end if;
    s := jsonb_set(s,'{messages}',s->'messages'||turn);
    perform collab_ledger(1,1,'save','resume',rev,s,token);
    perform collab_ledger(1,1,'release','resume',0,null,token);
  end loop;
  if not exists(select 1 from collab_sessions where id='resume' and snapshot#>>'{messages,-1,id}'='result'
      and snapshot->>'stageIndex'='0' and snapshot->>'status'='running') then
    raise exception 'consultation state changed';
  end if;
  rev := rev + 1;
  s := s || jsonb_build_object('revision',rev,'messages',s->'messages'||'{"id":"later","type":"human","actorId":1,
    "text":"@测试","stageIndex":0,"consultationId":"later","recipients":[2]}'::jsonb);
  perform collab_ledger(1,1,'save','resume',rev,s,'');
  rev := rev + 1;
  s := s || jsonb_build_object('revision',rev,'messages',s->'messages'||'{"id":"normal","type":"human",
    "actorId":1,"stageIndex":0,"text":"继续需求"}'::jsonb);
  perform collab_ledger(1,1,'save','resume',rev,s,'');
  rev := rev + 1;
  perform collab_ledger(1,1,'acquire','resume',rev,null,token);
  turn := test_plan || '{"id":"resume_later","consultationId":"later"}';
  begin
    s := s || jsonb_build_object('revision',rev,'messages',s->'messages'||turn);
    perform collab_ledger(1,1,'save','resume',rev,s,token);
    raise exception 'consultation continued after a normal message';
  exception when others then if sqlerrm not like '[INVALID_CONSULTATION]%' then raise; end if; end;
  perform collab_ledger(1,1,'release','resume',0,null,token);
end$$;
