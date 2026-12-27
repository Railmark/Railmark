reset role;
do $$
declare
  session jsonb := (select snapshot from public.collab_sessions where id='flow');
  node jsonb := '{"id":"host","slot":"clarifier","actorId":2,"approverId":5,"inputs":[],"label":"主持"}';
  entry jsonb := jsonb_build_object('step',node,'operatorId',1,'kind','pass','round',1,
    'collabApproval','{"summaryId":"ok","decisionId":"yes"}'::jsonb);
  body jsonb;
  invalid jsonb;
begin
  session := jsonb_set(session,'{stages,1,slot}','"coder"');
  update public.collab_sessions set snapshot=session,lease_actor=1,lease_expires=clock_timestamp()+interval '1 minute'
    where id='flow';
  body := jsonb_build_object('run',jsonb_build_object('runId',gen_random_uuid(),'collabSessionId','flow',
    'plan',jsonb_build_object('workflow',session->'workflowId','steps',jsonb_build_array(node)),
    'log',jsonb_build_array(entry)));
  perform private.workflow_record_events(1,'req:1',1,null,body,'leased',1,gen_random_uuid());
  for invalid in select v from jsonb_array_elements(jsonb_build_array(
    body #- '{run,log,0,collabApproval}',
    jsonb_set(body,'{run,collabSessionId}','"room"'),
    jsonb_set(body,'{run,log,0,collabApproval,decisionId}','"ack"'),
    jsonb_set(body,'{run,log,0,collabApproval,summaryId}','"old"'),
    jsonb_set(body,'{run,log,0,approvedBy}','5'),
    jsonb_set(body,'{run,log,0,operatorId}','5'),
    jsonb_set(body,'{run,log}',jsonb_build_array(entry,entry))
  )) v loop
    begin
      perform private.workflow_record_events(1,'req:1',1,null,invalid,'leased',1,gen_random_uuid());
      raise exception 'invalid approval replay accepted';
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    perform private.workflow_record_events(1,'req:1',1,body,
      jsonb_set(body,'{run,log,0,collabApproval,decisionId}','"other"'),'leased',1,gen_random_uuid());
    raise exception 'approval history overwritten';
  exception when others then if sqlerrm not like '[RECEIPT_TAMPER]%' then raise; end if;
  end;
  update public.collab_sessions set snapshot=jsonb_set(session,'{messages}',session->'messages'||
    '{"type":"summary","id":"new","actorId":2,"stageIndex":0,"text":"新版"}') where id='flow';
  begin
    perform private.workflow_record_events(1,'req:1',1,null,body,'leased',1,gen_random_uuid());
    raise exception 'old decision accepted';
  exception when insufficient_privilege then null;
  end;
  update public.collab_sessions set snapshot=jsonb_set(session,'{stages,1,slot}','"freeze"'),lease_actor=null,lease_expires=null where id='flow';
end$$;
set role authenticated;
