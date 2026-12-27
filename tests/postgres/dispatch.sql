-- Uses acceptance.sql team 1 (admin / developer) inside a rolled-back transaction.
reset role;
update team_actors set bot_engine='pi' where team_id=1 and id=4;
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  admin uuid:=auth.uid(); dev uuid:='00000000-0000-0000-0000-000000000002';
  device jsonb:=jsonb_build_object('id',gen_random_uuid(),'secret',repeat('a',64),'mode','team','name','Team Mac',
    'engines',jsonb_build_array('codex','grok','pi','pi:openai'));
  team jsonb:='{"calls":1,"amount":15,"currency":"CNY","timezone":"Asia/Shanghai"}';
  pol jsonb:=jsonb_build_object('botId',3,'mode','team','meter','calls','model','chosen','nodeId',device->>'id');
  msg jsonb:=jsonb_build_object('id',gen_random_uuid(),'body','重复退款？','botMentions',jsonb_build_array(3,2),
    'anchor','[{"blockId":"refund","text":"退款","start":0,"before":"","after":""}]'::jsonb);
  ask jsonb; job jsonb; task jsonb; proof jsonb; reply jsonb; state jsonb; denied jsonb; other jsonb;
begin
  begin perform 1 from private.dispatch_nodes;
    raise exception 'private access';
  exception when insufficient_privilege then null; end;
  begin perform dispatch(1,admin,'pair',device||'{"kind":"cloud"}');
    raise exception 'cloud accepted';
  exception when others then if sqlerrm<>'电脑授权信息无效' then raise;end if;end;
  if dispatch(1,admin,'pair',device||'{"probe":true}')<>'"missing"' then raise exception 'probe registered node'; end if;
  perform dispatch(1,admin,'pair',device||'{"pending":true}');
  if dispatch(1,admin,'pair',device||'{"probe":true}')<>'"active"' then raise exception 'pending proof failed'; end if;
  perform dispatch(1,admin,'pair',device||'{"pending":true}');
  state:=dispatch(1,admin,'state','{}');
  if jsonb_array_length(state->'nodes')<>1 or state#>>'{nodes,0,online}'<>'false' then raise exception 'pending replay'; end if;
  perform dispatch(1,admin,'claim',device||'{"heartbeat":true}');
  begin perform dispatch(1,admin,'policy',pol||'{"botId":4,"model":"google/model"}');
    raise exception 'wrong Pi provider';
  exception when others then if sqlerrm<>'请为 Pi 选择团队电脑已授权的模型提供商' then raise;end if;end;
  perform dispatch(1,admin,'policy',pol||'{"botId":4,"model":"openai/model"}');
  perform dispatch(1,admin,'budget',team);
  other:=msg||jsonb_build_object('id',gen_random_uuid(),'botMentions',jsonb_build_array(4));
  perform discussion(1,admin,1,other);
  job:=dispatch(1,admin,'ask',dispatch(1,admin,'lookup','{"botId":4}')||
    jsonb_build_object('commentId',other->>'id','requirementId',1));
  if job->>'status' is distinct from 'queued' or dispatch(1,admin,'claim',device)->>'model' is distinct from 'openai/model'
    then raise exception 'authorized Pi model rejected %',job; end if;
  perform dispatch(1,admin,'finish',device||jsonb_build_object('jobId',job->>'id','started',false,'error','configuration'));
  begin perform dispatch(1,admin,'policy',pol||'{"meter":"amount","maxCost":1,"engine":"grok"}');
    raise exception 'CLI amount meter granted';
  exception when others then if sqlerrm<>'当前引擎仅支持按调用次数计量' then raise;end if;end;
  perform dispatch(1,admin,'policy',pol);
  perform dispatch(1,admin,'policy',pol||'{"botId":2,"meter":"amount","maxCost":15}');
  perform set_config('request.jwt.claim.sub',dev::text,true);
  begin perform dispatch(1,dev,'budget',team);
    raise exception 'member can change budget';
  exception when others then if sqlerrm<>'仅管理员可调整授权或预算' then raise;end if;end;
  begin perform dispatch(1,admin,'state','{}');
    raise exception 'other account';
  exception when insufficient_privilege then null; end;
  perform discussion(1,dev,1,msg);
  ask:=dispatch(1,dev,'lookup',pol)||jsonb_build_object('requirementId',1,'commentId',msg->>'id');
  job:=dispatch(1,dev,'ask',ask||'{"engine":"claude","model":"wrong"}');
  if job->>'status'<>'queued' or dispatch(1,dev,'ask',ask)<>job then raise exception 'bad retry %',job; end if;
  if exists(select 1 from dispatch_signals) then raise exception 'device queue visible'; end if;
  other:=ask||jsonb_build_object('commentId',gen_random_uuid());
  perform discussion(1,dev,1,msg||jsonb_build_object('id',other->>'commentId'));
  denied:=dispatch(1,dev,'ask',other);
  if denied->>'status'<>'failed' or denied->>'reason'<>'团队月度调用次数已用尽' then raise exception 'overbook %',denied; end if;
  begin perform dispatch(1,dev,'claim',device);
    raise exception 'non-owner claim';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  begin perform dispatch(1,admin,'ask',ask);
    raise exception 'other member question accepted';
  exception when insufficient_privilege then null; end;
  begin perform dispatch(1,admin,'claim',device||jsonb_build_object('secret',repeat('b',64)));
    raise exception 'wrong proof accepted';
  exception when insufficient_privilege then null; end;
  if not exists(select 1 from dispatch_signals where job_id=(job->>'id')::uuid) then raise exception 'signal missing'; end if;
  task:=dispatch(1,admin,'claim',device);
  if task->>'engine' is distinct from 'codex' or task->>'model'<>'chosen' or task->>'quote'<>'退款'
    or task->>'question'<>'重复退款？' or dispatch(1,admin,'claim',device)<>'null'
    then raise exception 'task mismatch %',task; end if;
  proof:=device||jsonb_build_object('jobId',job->>'id');
  begin perform dispatch(1,admin,'finish',proof||'{"answer":"spoof","started":true}');
    raise exception 'unstarted answer';
  exception when others then if sqlerrm<>'任务未获启动许可' then raise;end if;end;
  perform dispatch(1,admin,'start',proof);
  if (select (x->>'expiresAt')::timestamptz from jsonb_array_elements(dispatch(1,admin,'state','{}')->'jobs') x
      where x->>'id'=job->>'id')-clock_timestamp()
    not between interval '590 seconds' and interval '600 seconds' then raise exception 'consultation timeout'; end if;
  begin perform dispatch(1,admin,'start',proof);
    raise exception 'second start allowed';
  exception when others then if sqlerrm<>'任务尚未领取、已启动或已失效' then raise;end if;end;
  reply:=dispatch(1,admin,'finish',proof||'{"answer":"去重","started":true,"tokens":100}');
  if reply->>'status'<>'answered' or dispatch(1,admin,'finish',proof||'{"answer":"second","started":true}')<>reply
    or (select count(*) from requirement_comments where reply_to=(msg->>'id')::uuid and body='去重' and author_id=3)<>1
    then raise exception 'bot reply mismatch %',reply; end if;
  state:=dispatch(1,admin,'state','{}');
  if state#>>'{usage,calls}'<>'1' or state#>>'{usage,reservedCalls}'<>'0' or state#>>'{usage,tokens}'<>'100'
    or state#>>'{usage,warnCalls}'<>'true' or state::text like '%'||(device->>'secret')||'%'
    then raise exception 'ledger mismatch %',state; end if;
  perform set_config('request.jwt.claim.sub',dev::text,true);
  if dispatch(1,dev,'ask',ask)->>'id'<>job->>'id'
    or not exists(select 1 from discussion_notifications where comment_id=(reply->>'replyId')::uuid)
    then raise exception 'missing notification'; end if;
  -- Amount and count reservations are independent. Missing cost stays held.
  ask:=ask||dispatch(1,dev,'lookup','{"botId":2}');
  if ask->>'engine' is distinct from 'grok' then raise exception 'direct engine fixture'; end if;
  job:=dispatch(1,dev,'ask',ask);
  if job->>'status'<>'queued' then raise exception 'amount blocked %',job; end if;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  proof:=device||jsonb_build_object('jobId',dispatch(1,admin,'claim',device)->>'jobId');
  perform dispatch(1,admin,'start',proof);
  perform dispatch(1,admin,'finish',proof||'{"started":true,"error":"failed"}');
  state:=dispatch(1,admin,'state','{}');
  if state#>>'{usage,reservedAmount}'<>'15' or state#>>'{usage,warnAmount}'<>'true' then raise exception 'lost hold'; end if;
  perform dispatch(1,admin,'reconcile',proof||'{"started":true,"cost":5.25}');
  state:=dispatch(1,admin,'state','{}');
  if state#>>'{usage,reservedAmount}'<>'0' or state#>>'{usage,amount}'<>'5.25' then raise exception 'bad settlement'; end if;
  perform dispatch(1,admin,'budget',team||'{"calls":3}');
  perform set_config('request.jwt.claim.sub',dev::text,true);
  if dispatch(1,dev,'ask',other)->>'status'<>'failed' then raise exception 'auto retry'; end if;
  other:=other||jsonb_build_object('retryOf',denied->>'id');
  job:=dispatch(1,dev,'ask',other);
  if job->>'status'<>'queued' or dispatch(1,dev,'ask',other)<>job then raise exception 'retry issue'; end if;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  proof:=device||jsonb_build_object('jobId',dispatch(1,admin,'claim',device)->>'jobId');
  perform dispatch(1,admin,'finish',proof||'{"started":false,"error":"configuration"}');
  if dispatch(1,admin,'state','{}')#>>'{usage,calls}'<>'1' then raise exception 'pre-start refusal billed'; end if;
end $$;
-- Real session membership and the exact same allowance apply to non-comment calls.
do $$
declare n jsonb; args jsonb; job jsonb; state jsonb; lease text:=gen_random_uuid()::text;
begin
  state:=dispatch(1,auth.uid(),'state','{}');
  n:=jsonb_build_object('id',state#>>'{nodes,0,id}','secret',repeat('a',64));
  args:=n||dispatch(1,auth.uid(),'lookup','{"botId":3}')||
    jsonb_build_object('sessionId','discussion','requirementId',1,'jobId',gen_random_uuid());
  begin perform dispatch(1,auth.uid(),'reserve',args||'{"engine":"claude"}');
    raise exception 'wrong workflow engine';
  exception when others then if sqlerrm<>'协作上下文或模型不符' then raise;end if;end;
  begin perform dispatch(1,auth.uid(),'reserve',args);
    raise exception 'reservation accepted without active lease';
  exception when others then if sqlerrm<>'协作会话不可执行' then raise;end if;end;
  perform collab_ledger(1,1,'acquire','discussion',(select revision from collab_sessions where team_id=1 and id='discussion'),null,lease);
  job:=dispatch(1,auth.uid(),'reserve',args);
  perform dispatch(1,auth.uid(),'start',args);
  if (dispatch(1,auth.uid(),'state','{}')#>>'{jobs,0,expiresAt}')::timestamptz-clock_timestamp()
    not between interval '890 seconds' and interval '900 seconds' then raise exception 'workflow timeout'; end if;
  perform dispatch(1,auth.uid(),'finish',args||'{"started":true}');
  perform collab_ledger(1,1,'release','discussion',0,null,lease);
  if job->>'jobId'<>args->>'jobId' or dispatch(1,auth.uid(),'state','{}')#>>'{usage,calls}'<>'2'
    then raise exception 'workflow accounting'; end if;
end $$;
-- Switching a direct engine to a CLI invalidates amount metering even for a freshly fetched version.
reset role;
update team_actors set bot_engine='codex' where team_id=1 and id=2;
set local role authenticated;
do $$ declare q jsonb; cid uuid:=gen_random_uuid();
begin
  perform discussion(1,auth.uid(),1,jsonb_build_object('id',cid,'body','新引擎','botMentions',jsonb_build_array(2)));
  q:=dispatch(1,auth.uid(),'lookup','{"botId":2}')||jsonb_build_object('requirementId',1,'commentId',cid);
  if dispatch(1,auth.uid(),'ask',q)->>'reason' is distinct from '当前引擎仅支持按调用次数计量'
    then raise exception 'old amount grant reused by CLI'; end if;
end $$;
reset role;
update team_actors set bot_engine='grok' where team_id=1 and id=2;
set local role authenticated;
-- Set up two devices for one user and verify the personal preference stays private.
select dispatch(1,auth.uid(),'policy','{"botId":3,"mode":"personal","meter":"calls","model":"chosen"}');
set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
select dispatch(1,auth.uid(),'pair',jsonb_build_object('id','20000000-0000-0000-0000-000000000001',
  'secret',repeat('c',64),'name','A','mode','personal','engines',jsonb_build_array('codex')));
select dispatch(1,auth.uid(),'pair',jsonb_build_object('id','20000000-0000-0000-0000-000000000002',
  'secret',repeat('d',64),'name','B','mode','personal','engines',jsonb_build_array('codex')));
select dispatch(1,auth.uid(),'prefer','{"id":"20000000-0000-0000-0000-000000000002"}');
select discussion(1,auth.uid(),1,'{"id":"20000000-0000-0000-0000-000000000003","body":"请问？","botMentions":[3]}');
reset role;
update private.dispatch_nodes set last_seen=clock_timestamp()-interval '2 minutes'
  where id='20000000-0000-0000-0000-000000000002';
set local role authenticated;
do $$
declare
  pref jsonb:=jsonb_build_object('id','20000000-0000-0000-0000-000000000002','secret',repeat('d',64),
    'engines',jsonb_build_array('codex'));
  alt jsonb:=pref||jsonb_build_object('id','20000000-0000-0000-0000-000000000001','secret',repeat('c',64));
  q jsonb:=dispatch(1,auth.uid(),'lookup','{"botId":3}')||
    '{"requirementId":1,"commentId":"20000000-0000-0000-0000-000000000003"}'::jsonb;
  job jsonb; task jsonb;
begin
  begin perform dispatch(1,auth.uid(),'ask',q||jsonb_build_object('client','web','nodeId',alt->>'id'));
    raise exception 'foreign preference';
  exception when others then if sqlerrm<>'首选电脑已更换，请重新核对' then raise;end if;end;
  job:=dispatch(1,auth.uid(),'ask',q);
  if job->>'status'<>'failed' or job->>'nodeId'<>pref->>'id' or job->>'reason' not like '%离线%'
    then raise exception 'wrong offline routing %',job; end if;
  if dispatch(1,auth.uid(),'claim',pref)<>'null' or dispatch(1,auth.uid(),'ask',q)<>job
    then raise exception 'automatic replay on connect'; end if;
  job:=dispatch(1,auth.uid(),'ask',q||jsonb_build_object('retryOf',job->>'id'));
  if job->>'status'<>'queued' or dispatch(1,auth.uid(),'claim',alt)<>'null'
    or dispatch(1,auth.uid(),'claim',pref||'{"heartbeat":true}')<>'null'
    then raise exception 'reservation stolen'; end if;
  task:=dispatch(1,auth.uid(),'claim',pref);
  perform dispatch(1,auth.uid(),'start',pref||jsonb_build_object('jobId',task->>'jobId'));
end $$;
reset role;
-- Simulate the protocol envelope for a future cloud operator, without enabling pairing.
do $$
declare sample private.dispatch_jobs; payload jsonb;
begin
  select * into strict sample from private.dispatch_jobs where status='started' and mode='personal';
  payload:=private.dispatch_task(sample);
  update private.dispatch_nodes set kind='cloud' where id=sample.node_id;
  if private.dispatch_task(sample)<>payload or payload->>'mode'<>'personal' then raise exception 'incompatible envelope'; end if;
  update private.dispatch_nodes set kind='computer' where id=sample.node_id;
end $$;
update private.dispatch_jobs set expires_at=clock_timestamp()-interval '1 second' where status='started';
set local role authenticated;
do $$
declare
  pref jsonb:=jsonb_build_object('id','20000000-0000-0000-0000-000000000002','secret',repeat('d',64),
    'engines',jsonb_build_array('codex'));
  q jsonb:=dispatch(1,auth.uid(),'lookup','{"botId":3}')||
    '{"requirementId":1,"commentId":"20000000-0000-0000-0000-000000000003"}'::jsonb;
  job jsonb; proof jsonb;
begin
  job:=dispatch(1,auth.uid(),'ask',q);
  if job->>'status'<>'unknown' or dispatch(1,auth.uid(),'ask',q||jsonb_build_object('retryOf',job->>'id'))<>job
    then raise exception 'unknown task retried'; end if;
  proof:=pref||jsonb_build_object('jobId',job->>'id');
  perform dispatch(1,auth.uid(),'finish',proof||'{"answer":"late","started":true}');
  if exists(select 1 from requirement_comments where body='late')
    or dispatch(1,auth.uid(),'state','{}')#>>'{usage,calls}'<>'2' then raise exception 'late/charged'; end if;
  job:=dispatch(1,auth.uid(),'ask',q||jsonb_build_object('retryOf',job->>'id'));
  perform dispatch(1,auth.uid(),'claim',pref||'{"engines":["claude"]}');
  if dispatch(1,auth.uid(),'ask',q)->>'reason' not like '%codex%' then raise exception 'engine switched'; end if;
  perform dispatch(1,auth.uid(),'revoke',pref);
  perform dispatch(1,auth.uid(),'revoke',pref);
  if dispatch(1,auth.uid(),'pair',pref||'{"mode":"personal","probe":true}')<>'"retired"' then raise exception 'retired'; end if;
  begin perform dispatch(1,auth.uid(),'pair',pref||'{"mode":"personal","name":"B"}');
    raise exception 'retired grant restored';
  exception when others then if sqlerrm<>'请重新配对电脑' then raise;end if;end;
  begin perform dispatch(1,auth.uid(),'claim',pref);
    raise exception 'revoked claim';
  exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$ begin
  if jsonb_array_length(dispatch(1,auth.uid(),'state','{}')->'nodes')<>1 then raise exception 'device privacy'; end if;
end $$;
-- A later cancellation never turns a consultation into a workflow permit.
select collab_ledger(1,1,'acquire','discussion',
  (select revision from collab_sessions where team_id=1 and id='discussion'),null,gen_random_uuid()::text);
reset role;
update requirements set state='canceled' where id=1;
do $$ begin
  begin
    update requirements set acceptance='late comment' where id=1;
    raise exception 'frozen issue was editable';
  exception when raise_exception then
    if sqlerrm <> '需求已取消' then raise; end if;
  end;
end $$;
set local role authenticated;
do $$
declare
  node jsonb; args jsonb; q jsonb; receipt jsonb;
  msg jsonb:=jsonb_build_object('id',gen_random_uuid(),'body','还可以咨询吗？','botMentions',jsonb_build_array(3));
begin
  node:=jsonb_build_object('id',dispatch(1,auth.uid(),'state','{}')#>>'{nodes,0,id}',
    'secret',repeat('a',64),'engines',jsonb_build_array('codex'));
  perform discussion(1,auth.uid(),1,msg);
  q:=dispatch(1,auth.uid(),'lookup','{"botId":3}')||jsonb_build_object('requirementId',1,'commentId',msg->>'id');
  perform dispatch(1,auth.uid(),'policy',jsonb_build_object('botId',3,'mode','team','meter','calls',
    'model','chosen','nodeId',node->>'id'));
  begin perform dispatch(1,auth.uid(),'ask',q);
    raise exception 'silent payer switch';
  exception when others then if sqlerrm<>'授权已变更，请重新核对' then raise;end if;end;
  args:=node||dispatch(1,auth.uid(),'lookup','{"botId":3}')||
    jsonb_build_object('sessionId','discussion','requirementId',1,'jobId',gen_random_uuid());
  begin perform dispatch(1,auth.uid(),'reserve',args);
    raise exception 'canceled session launched';
  exception when others then if sqlerrm<>'协作会话不可执行' then raise;end if;end;
  perform dispatch(1,auth.uid(),'ask',q||dispatch(1,auth.uid(),'lookup','{"botId":3}'));
  receipt:=node||jsonb_build_object('jobId',dispatch(1,auth.uid(),'claim',node)->>'jobId');
  perform dispatch(1,auth.uid(),'start',receipt);
  if dispatch(1,auth.uid(),'finish',receipt||'{"started":true,"answer":"允许咨询"}')->>'status'<>'answered'
    or (select state from requirements where id=1)<>'canceled'
    then raise exception 'canceled consultation failed'; end if;
end $$;
reset role;
update private.dispatch_jobs set month=(month-interval '1 month')::date;
delete from team_members where team_id=1 and user_id='00000000-0000-0000-0000-000000000002';
set local role authenticated;
do $$ begin
  if dispatch(1,auth.uid(),'state','{}')#>>'{usage,calls}'<>'0' then raise exception 'monthly reset'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
  begin perform dispatch(1,auth.uid(),'state','{}');
    raise exception 'former member';
  exception when insufficient_privilege then null; end;
end $$;
