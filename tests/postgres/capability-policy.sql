-- Run with the disposable team-1 test workspace in capability-policy.mjs.
do $test$
declare
  ceiling jsonb := '[{"capability":"db.read","target":"orders-test"},{"capability":"web.read","target":"page"},{"capability":"web.interact","target":"page"}]';
  perms jsonb := '[{"capability":"db.read","target":"orders-test","required":true}]';
  n jsonb := '{"actorId":2,"slot":"custom","inputs":[],"nodePolicy":{"questions":true,"review":false,"outputName":"Check","requirements":"","capabilityActorId":2}}';
  bad jsonb;
begin
  update public.team_actors set bot_config=jsonb_build_object('capabilities',ceiling) where team_id=1 and id=2;
  if not found then raise exception 'no fixture actor';end if;
  n:=jsonb_set(n,'{nodePolicy,capabilities}',perms);
  perform private.collab_node_policy(1,'[]',n);
  perform private.collab_node_policy(1,'[]',(n#-'{nodePolicy,capabilityActorId}')#-'{nodePolicy,capabilities}');
  foreach bad in array array[
    jsonb_set(n,'{nodePolicy,capabilityActorId}','3'),
    n#-'{nodePolicy,capabilityActorId}',
    jsonb_set(n,'{nodePolicy,capabilities}',perms||perms),
    jsonb_set(n,'{nodePolicy,capabilities,0,target}','"other"'),
    jsonb_set(n,'{nodePolicy,capabilities,0,required}','"true"'),
    jsonb_set(n,'{nodePolicy,capabilities,0,secret}','"never"'),
    jsonb_set(n,'{nodePolicy,capabilities}','[{"capability":"web.interact","target":"page","required":true}]'),
    jsonb_set(n,'{nodePolicy,capabilities}','[{"capability":"web.read","target":"page","required":false},{"capability":"web.interact","target":"page","required":true}]')
  ] loop
    begin
      perform private.collab_node_policy(1,'[]',bad);
      raise exception 'bad node accepted';
    exception when others then if sqlerrm not like '[INVALID_CAPABILITIES]%' then raise;end if;end;
  end loop;
  begin
    update public.team_actors set bot_config='{}' where team_id=1 and id=2;
    raise exception 'old editor lost capability scope';
  exception when others then if sqlerrm not like '[CAPABILITIES_REQUIRED]%' then raise;end if;end;
  begin
    update public.team_actors set bot_config='{"capabilities":[{"capability":"db.write","target":"orders-test"}]}' where team_id=1 and id=2;
    raise exception 'invalid declaration accepted';
  exception when others then if sqlerrm not like '[INVALID_CAPABILITIES]%' then raise;end if;end;
  update public.team_actors set bot_config='{"capabilities":[]}' where team_id=1 and id=2;
  begin
    perform private.collab_node_policy(1,'[]',n);
    raise exception 'cleared permission accepted';
  exception when others then if sqlerrm not like '[INVALID_CAPABILITIES]%' then raise;end if;end;
end $test$;
