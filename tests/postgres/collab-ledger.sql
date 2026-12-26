-- Reuse the acceptance fixture with product 1 and developer 5.
set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  snapshot jsonb := '{"id":"session_a","revision":0,"requirementId":1,"name":"退款协作","status":"running","stageIndex":0,
    "stages":[{"title":"红队审核","slot":"spec_reviewer","actorId":2},{"title":"编码","slot":"coder","actorId":3}],
    "messages":[],"docs":[],"comments":[],"assets":[],"updatedAt":"2026-12-26T10:00:00Z"}';
  secret text := gen_random_uuid()::text;
  view_data jsonb;
begin
  perform collab_ledger(1,1,'save','session_a',0,snapshot,'');
  perform collab_ledger(1,1,'acquire','session_a',1,null,secret);
  view_data := collab_ledger(1,1,'list','',0,null,'');
  if view_data#>>'{0,lease,owner}' <> '产品' or view_data::text like '%'||secret||'%' then raise exception 'lease visibility'; end if;
  begin
    perform collab_ledger(1,1,'renew','session_a',0,null,'bad');
    raise exception 'wrong token accepted';
  exception when others then if sqlerrm not like '[LEASE_HELD] 产品%' then raise; end if; end;
  snapshot := snapshot || '{"revision":1,"status":"blocked","gate":{"id":"g","kind":"redteam","ownerActorId":1,"reason":"范围"},
    "docs":[{"id":"d","actorId":2,"kind":"requirement","version":1,"markdown":"需求"}],
    "messages":[{"id":"g","stageIndex":0,"type":"question","actorId":2,"text":"范围"}]}';
  perform collab_ledger(1,1,'save','session_a',1,snapshot,secret);
  perform collab_ledger(1,1,'release','session_a',0,null,secret);
  begin
    perform collab_ledger(1,1,'save','session_a',1,snapshot||'{"name":"旧版本"}','');
    raise exception 'stale revision accepted';
  exception when others then if sqlerrm not like '[CAS_CONFLICT]%' then raise; end if; end;
  snapshot := (snapshot - 'gate') || '{"revision":2,"status":"running","stageIndex":1,"override":{"actorId":5,"reason":"同意","gateId":"g"}}';
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
  perform collab_ledger(1,5,'acquire','session_a',2,null,secret);
  begin
    perform collab_ledger(1,5,'save','session_a',2,snapshot,secret);
    raise exception 'override by non-admin';
  exception when insufficient_privilege then null; end;
  begin
    perform collab_ledger(1,5,'save','session_a',2,snapshot-'override',secret);
    raise exception 'gate bypassed';
  exception when insufficient_privilege then null; end;
  perform collab_ledger(1,5,'release','session_a',0,null,secret);
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
  perform collab_ledger(1,1,'acquire','session_a',2,null,secret);
  perform collab_ledger(1,1,'save','session_a',2,jsonb_set(snapshot,'{override,actorId}','1'),secret);
  perform collab_ledger(1,1,'release','session_a',0,null,secret);
  snapshot := jsonb_set(snapshot,'{override,actorId}','1') || '{"revision":3}';
  foreach view_data in array array['{"name":"/Users/abc/project"}'::jsonb,'{"name":"sk-test-secret12345678"}',
    '{"name":"```go\nfunc demo() {}\n```"}','{"name":"thinking.delta"}','{"name":"func main() {}"}','{"name":"secret = value"}','{"name":"C:\\Users\\abc"}'] loop
    begin
      perform collab_ledger(1,1,'save','session_a',3,snapshot||view_data,'');
      raise exception 'sensitive content accepted';
    exception when others then if sqlerrm not like '[FORBIDDEN_%' then raise; end if; end;
  end loop;
  begin
    perform collab_ledger(1,1,'save','session_a',3,jsonb_set(snapshot,'{docs,0,markdown}','"变更"'),'');
    raise exception 'history overwritten';
  exception when others then if sqlerrm not like '[HISTORY_CHANGED]%' then raise; end if; end;
  if (select count(*) from collab_milestones where type in ('gate.locked','gate.unlocked','doc.published','milestone.question')) <> 4 then
    raise exception 'missing milestones';
  end if;
  perform collab_ledger(1,1,'acquire','session_a',3,null,secret);
  snapshot := snapshot || '{"status":"blocked","gate":{"id":"h","kind":"question","ownerActorId":1,"reason":"分支"}}';
  perform collab_ledger(1,1,'save','session_a',3,snapshot,secret);
  snapshot := snapshot || '{"revision":4,"runId":"r2"}';
  snapshot := jsonb_set(snapshot,'{docs}',snapshot->'docs'||'{"id":"d2","actorId":2,"version":2,"kind":"requirement","markdown":"修订"}');
  snapshot := jsonb_set(snapshot,'{messages}',snapshot->'messages'||'[{"id":"p","stageIndex":0,"actorId":2,"type":"plan","text":"修订"},
    {"id":"s","stageIndex":0,"actorId":2,"type":"summary","text":"已修订","docId":"d2","unverifiedItems":[]}]');
  begin
    perform collab_ledger(1,1,'save','session_a',4,jsonb_set(snapshot,'{docs,1,actorId}','5'),secret);
    raise exception 'revision author spoofed';
  exception when others then if sqlerrm not like '[INVALID_DOC]%' then raise; end if; end;
  begin
    perform collab_ledger(1,1,'save','session_a',4,jsonb_set(snapshot,'{stageIndex}','0'),secret);
    raise exception 'gate moved';
  exception when others then if sqlerrm not like '[GATE_LOCKED]%' then raise; end if; end;
  begin
    perform collab_ledger(1,1,'save','session_a',4,snapshot,secret);
    raise exception 'new revision accepted without renewed review';
  exception when others then if sqlerrm not like '[REDTEAM_LOCKED]%' then raise; end if; end;
  snapshot := (snapshot-'gate') || '{"status":"running","stageIndex":0,"comments":[{"actorId":1,"docId":"d","anchor":"AC1","text":"核对新版"}]}';
  snapshot := jsonb_set(snapshot,'{messages,2,commentIndex}','0');
  snapshot := jsonb_set(snapshot,'{messages}',snapshot->'messages'||'{"id":"back","stageIndex":1,"actorId":1,"type":"human","returnTo":0,"text":"重审"}');
  perform collab_ledger(1,1,'save','session_a',4,snapshot,secret);
  snapshot := snapshot || '{"revision":5,"stageIndex":1}';
  begin
    perform collab_ledger(1,1,'save','session_a',5,snapshot,secret);
    raise exception 'review bypassed';
  exception when others then if sqlerrm not like '[REDTEAM_LOCKED]%' then raise; end if; end;
  snapshot := jsonb_set(snapshot,'{messages}',snapshot->'messages'||'{"id":"ok","stageIndex":0,"actorId":2,"type":"summary","reviewedDocId":"d2","unverifiedItems":[],"text":"通过"}');
  perform collab_ledger(1,1,'save','session_a',5,snapshot,secret);
  perform collab_ledger(1,1,'release','session_a',0,null,secret);
  begin
    update collab_sessions set revision=0;
    raise exception 'direct write accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
  if exists(select 1 from collab_sessions) or exists(select 1 from collab_milestones) then raise exception 'cross-team read'; end if;
end$$;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';

-- A new baseline may not be accepted with an older test report.
do $$
declare
  body jsonb := '{"id":"accept_versions","revision":0,"requirementId":1,"name":"验收版本","status":"running","stageIndex":0,
    "stages":[{"title":"测试","slot":"tester","actorId":2},{"title":"人工验收","slot":"review","actorId":1}],
    "messages":[],"docs":[],"comments":[],"assets":[],"updatedAt":"2026-12-26T10:00:00Z"}';
  secret text := gen_random_uuid()::text;
  rev bigint := (select revision from requirements where team_id=1 and id=1);
begin
  perform collab_ledger(1,1,'save','accept_versions',0,body,'');
  perform collab_ledger(1,1,'acquire','accept_versions',1,null,secret);
  body := body || '{"revision":1,"stageIndex":1,"status":"blocked","gate":{"id":"g2","ownerActorId":1,"kind":"acceptance","reason":"验收"},
    "docs":[{"id":"d2","actorId":2,"kind":"requirement","version":1,"markdown":"新条件"},
            {"id":"old","actorId":2,"kind":"report","version":1,"markdown":"未核对项","requirementDocId":"d1"}]}';
  body := jsonb_set(body,'{docs,1,requirementRevision}',to_jsonb(rev));
  perform collab_ledger(1,1,'save','accept_versions',1,body,secret);
  body := (body-'gate') || '{"revision":2,"status":"completed"}';
  begin
    perform collab_ledger(1,1,'save','accept_versions',2,body,secret);
    raise exception 'obsolete report accepted';
  exception when others then if sqlerrm not like '[STALE_REPORT]%' then raise; end if; end;
  body := body || '{"stageIndex":0,"status":"running","messages":[{"type":"human","actorId":1,"stageIndex":1,"id":"ret","returnTo":0,"text":"重测"}]}';
  perform collab_ledger(1,1,'save','accept_versions',2,body,secret);
  body := body || '{"revision":3,"stageIndex":1}';
  body := jsonb_set(body,'{docs}',body->'docs'||jsonb_build_object('id','new','actorId',2,'kind','report','version',2,
    'markdown','未核对项','requirementDocId','d2','requirementRevision',rev));
  begin
    perform collab_ledger(1,1,'save','accept_versions',3,jsonb_set(body,'{docs,2,retestRequired}','true')||'{"status":"completed"}',secret);
    raise exception 'report needing retest accepted';
  exception when others then if sqlerrm not like '[STALE_REPORT]%' then raise; end if; end;
  perform collab_ledger(1,1,'save','accept_versions',3,body,secret);
  perform collab_ledger(1,1,'save','accept_versions',4,body||'{"revision":4,"status":"completed"}',secret);
  perform collab_ledger(1,1,'release','accept_versions',0,null,secret);
end$$;

-- Both delivery groups count, including two groups of the same project.
reset role;
begin;
with project as (insert into projects(team_id,name) values(1,'核验') returning id)
insert into deliveries(team_id,requirement_id,project_id,group_name,branch)
select 1,1,id,group_name,group_name from project cross join (values('frontend'),('backend')) d(group_name);
set local role authenticated;
do $$
declare
  id text;
  body jsonb;
  status text;
  decision jsonb;
  retry jsonb;
  secret text := gen_random_uuid()::text;
  rev bigint := (select revision from requirements r where r.team_id=1 and r.id=1);
  prefix text := E'人工核验依据（未计入自动实测）\n';
  evidence text := E'[1] API\n[2] Web';
  value text;
begin
  foreach status in array array['manual','failed','return'] loop
    id := 'verify_'||status;
    body := jsonb_build_object('id',id) || '{"revision":0,"requirementId":1,"name":"验证","status":"running","stageIndex":0,
      "stages":[{"title":"研发","slot":"coder","actorId":3},{"title":"测试","slot":"tester","actorId":2},
        {"title":"复核","slot":"custom","actorId":3},{"title":"人工验收","slot":"review","actorId":1}],
      "messages":[],"docs":[],"comments":[],"assets":[],"updatedAt":"2026-12-26T10:00:00Z"}';
    perform collab_ledger(1,1,'save',id,0,body,'');
    perform collab_ledger(1,1,'acquire',id,1,null,secret);
    body := body || '{"revision":1,"stageIndex":1}';
    perform collab_ledger(1,1,'save',id,1,body,secret);
    body := body || '{"revision":2,"status":"blocked","gate":{"id":"g","kind":"question","ownerActorId":1,"reason":"核验"},
      "docs":[{"id":"r","kind":"report","actorId":2,"version":1,"markdown":"未核对项"}],
      "messages":[{"type":"failed","actorId":2,"stageIndex":1,"id":"f","docId":"r","text":"未完成"},
                  {"type":"question","actorId":2,"stageIndex":1,"id":"g","text":"核验"}]}';
    body := jsonb_set(body,'{gate,verification}',to_jsonb(case when status='return' then 'failed' else status end));
    body := jsonb_set(body,'{docs,0,requirementRevision}',to_jsonb(rev));
    perform collab_ledger(1,1,'save',id,2,body,secret);
    decision := (body-'gate') || '{"revision":3,"status":"running"}';
    begin
      perform collab_ledger(1,1,'save',id,3,decision,secret);
      raise exception 'cleared gate without decision';
    exception when others then if sqlerrm not like '[GATE_LOCKED]%' then raise; end if; end;
    begin
      perform collab_ledger(1,1,'save',id,3,body||'{"revision":3,"gate":{"id":"g","kind":"question","ownerActorId":1,"reason":"核验"}}',secret);
      raise exception 'replaced verification gate';
    exception when others then if sqlerrm not like '[GATE_LOCKED]%' then raise; end if; end;
    decision := jsonb_set(decision,'{messages}',body->'messages'||'{"id":"h","type":"human","actorId":1,"stageIndex":1,"text":"重测"}');
    retry := decision;
    decision := decision||'{"stageIndex":2}';
    foreach value in array array['重测',prefix||'[1] API',prefix||E'[1] API\n[1] Web',prefix||E'[2] Web\n[1] API',
      prefix||E'[1] API\n[2] ',prefix||E'[1] API\n[2] Web\n[3] Extra'] loop
      begin
        perform collab_ledger(1,1,'save',id,3,jsonb_set(decision,'{messages,2,text}',to_jsonb(value)),secret);
        raise exception 'incomplete evidence accepted';
      exception when others then if sqlerrm not like '[STALE_REPORT]%' then raise; end if; end;
    end loop;
    decision := jsonb_set(decision,'{messages,2,text}',to_jsonb(prefix||evidence));
    begin
      perform collab_ledger(1,1,'save',id,3,decision||'{"stageIndex":3}',secret);
      raise exception 'custom step skipped';
    exception when others then if sqlerrm not like '[INVALID_SESSION]%' then raise; end if; end;
    if status='return' then
      decision := jsonb_set(retry,'{messages,2,returnTo}','0')||'{"stageIndex":0}';
      perform collab_ledger(1,1,'save',id,3,decision,secret);
    elsif status='manual' then
      perform collab_ledger(1,1,'save',id,3,decision,secret);
    else
      begin
        perform collab_ledger(1,1,'save',id,3,decision,secret);
        raise exception 'failed verification bypassed';
      exception when others then if sqlerrm not like '[STALE_REPORT]%' then raise; end if; end;
      perform collab_ledger(1,1,'save',id,3,retry,secret);
      retry := retry || '{"revision":4,"stageIndex":2}';
      begin
        perform collab_ledger(1,1,'save',id,4,retry,secret);
        raise exception 'retry progressed without a report';
      exception when others then if sqlerrm not like '[STALE_REPORT]%' then raise; end if; end;
      retry := jsonb_set(retry,'{docs}',retry->'docs'||jsonb_build_object('id','r2','kind','report','actorId',2,
        'version',2,'markdown','未核对项','requirementRevision',rev));
      retry := jsonb_set(retry,'{messages}',retry->'messages'||'{"id":"s","type":"summary","actorId":2,"stageIndex":1,
        "text":"复验","docId":"r2","unverifiedItems":[]}');
      perform collab_ledger(1,1,'save',id,4,retry,secret);
    end if;
    perform collab_ledger(1,1,'release',id,0,null,secret);
  end loop;
end$$;
rollback;
set role authenticated;

-- A new revision number on the report alone cannot refresh its AC source.
reset role;
do $$
declare
  req record;
  doc jsonb;
  report jsonb;
begin
  select id,revision,acceptance into strict req from requirements where team_id=1 and id=1;
  doc := jsonb_build_object('requirementId',req.id,'docs',jsonb_build_array(jsonb_build_object(
    'id','d','kind','requirement','sourceAcceptanceHash',encode(sha256(convert_to(req.acceptance,'UTF8')),'hex'))));
  report := jsonb_build_object('requirementDocId','d','requirementRevision',req.revision);
  if not private.collab_report_current(doc,report) then raise exception 'current source rejected'; end if;
  doc := jsonb_set(doc,'{docs,0,sourceAcceptanceHash}',to_jsonb(repeat('0',64)));
  if private.collab_report_current(doc,report) then raise exception 'outdated source accepted'; end if;
  perform private.collab_verify_decision(
    '{"stageIndex":1,"gate":{"verification":"manual","ownerActorId":1},"messages":[],"docs":[]}',
    '{"stageIndex":0,"status":"running","stages":[{"slot":"clarifier"},{"slot":"tester"}],"docs":[],
      "messages":[{"stageIndex":1,"actorId":1,"type":"human","returnTo":0,"text":"重新澄清"}]}',report);
end$$;
set role authenticated;
