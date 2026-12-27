-- Only bounded verifier metadata and task references can enter the shared history.
create function private.collab_delivery_record(t bigint, old jsonb, body jsonb, item jsonb)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  record jsonb := item->'delivery'; node jsonb := body->'stages'->(item->>'stageIndex')::int;
  slot text := node->>'slot'; check_row jsonb; execution jsonb; task jsonb; ref jsonb;
  req bigint := (body->>'requirementId')::bigint; total int; kind text;
begin
  if record ? 'repairOf' then
    if record - array['repairOf','checks']<>'{}' or record->'checks' is distinct from '[]'
      or item->>'type' is distinct from 'human' or slot is distinct from 'tester' or old#>>'{gate,verification}' is distinct from 'failed'
      or item->'actorId' is distinct from old#>'{gate,ownerActorId}' or item->'stageIndex' is distinct from old->'stageIndex'
      or item->'returnTo' is distinct from body->'stageIndex' or body->'stages'->(item->>'returnTo')::int->>'slot' is distinct from 'coder'
      or record->'repairOf' is distinct from old#>'{messages,-2,id}' or old#>>'{messages,-2,type}' is distinct from 'failed'
      or not exists(select 1 from jsonb_array_elements(old#>'{messages,-2,delivery,checks}') c where c->>'status'='failed') then
      raise exception '[INVALID_DELIVERY] 返修依据与失败回执不一致';
    end if;
    return;
  end if;
  select count(*) into total from public.deliveries where team_id=t and requirement_id=req;
  if not body ? 'workflowSnapshot' or item->'actorId' is distinct from node->'actorId'
    or item->>'type' not in ('summary','failed') or item ?| array['commentIndex','consultationId','intervention']
    or jsonb_typeof(record) is distinct from 'object' or record - array['checks','tasks','reviewed','level'] <> '{}'
    or jsonb_typeof(record->'checks') is distinct from 'array' or jsonb_array_length(record->'checks')>total
    or (record ? 'level' and coalesce(record->>'level','') !~ '^[1-4]$')
    or (record ? 'tasks' and (jsonb_typeof(record->'tasks')<>'array' or jsonb_array_length(record->'tasks')>100
      or slot not in ('architect','coder','custom','tester')))
    or (record ? 'reviewed' and (jsonb_typeof(record->'reviewed')<>'boolean' or node#>>'{nodePolicy,review}' is distinct from 'true'
      or not exists(select 1 from jsonb_array_elements(body->'stages') st where st->>'slot'='coder'
        and node->'inputs' @> jsonb_build_array(st->'id'))))
    or (record->'checks'<>'[]' and slot not in ('coder','tester') and not record ? 'reviewed')
    or (item->>'type'='failed' and slot<>'tester') then
    raise exception '[INVALID_DELIVERY] 交付记录与当前节点不匹配';
  end if;
  for task in select v from jsonb_array_elements(record->'tasks') v loop
    if task - array['id','text','targets','tags','dependsOn'] <> '{}' or coalesce(task->>'id','') !~ '^T[1-9][0-9]*$'
      or coalesce(length(task->>'text'),0) not between 1 and 1200 or jsonb_typeof(task->'targets') is distinct from 'array'
      or jsonb_typeof(task->'tags') is distinct from 'array' or jsonb_typeof(task->'dependsOn') is distinct from 'array'
      or task->'tags'='[]' or (task->'targets'='[]' and total>0)
      or exists(select 1 from jsonb_array_elements_text(task->'targets') v where v !~ '^[1-9][0-9]*$' or v::int>total)
      or exists(select 1 from jsonb_array_elements_text(task->'tags') v where v !~ '^AC[1-9][0-9]*(V[1-9][0-9]*)?$')
      or exists(select 1 from jsonb_array_elements_text(task->'dependsOn') v where v !~ '^T[1-9][0-9]*$'
        or v=task->>'id' or not record->'tasks' @> jsonb_build_array(jsonb_build_object('id',v))) then
      raise exception '[INVALID_DELIVERY] 任务与仓库或验收编号不匹配';
    end if;
  end loop;
  kind := case when slot='tester' then 'verify_receipt' else 'delivery_product' end;
  for check_row in select v from jsonb_array_elements(record->'checks') v loop
    if check_row - array['target','owner','revision','artifact','base','digest','status','existing','diffDigest','scope','runs'] <> '{}'
      or coalesce(check_row->>'target','') !~ '^[1-9][0-9]*$' or (check_row->>'target')::int>total
      or coalesce(check_row->>'owner','') !~ '^[1-9][0-9]*$'
      or coalesce(check_row->>'revision','') !~ '^[1-9][0-9]*$'
      or coalesce(check_row->>'digest','') !~ '^[a-f0-9]{64}$' or coalesce(check_row->>'base','') !~ '^[a-f0-9]{40}([a-f0-9]{24})?$'
      or coalesce(check_row->>'diffDigest','') !~ '^[a-f0-9]{64}$'
      or coalesce(check_row->>'status','') not in ('passed','manual','failed')
      or (check_row ? 'existing' and check_row->'existing'<>'true')
      or (check_row ? 'scope' and (check_row->'scope' - array['files','modules','added','removed','tests','sensitive']<>'{}'
        or exists(select 1 from jsonb_each(check_row->'scope') v where jsonb_typeof(v.value) not in ('number','boolean'))))
      or (check_row ? 'runs' and (jsonb_typeof(check_row->'runs')<>'array' or jsonb_array_length(check_row->'runs')>8))
      or not exists(select 1 from public.workflow_trusted_receipts r where r.team_id=t and r.requirement_id=req
        and r.event_kind=kind and r.artifact=check_row->>'artifact' and r.digest=check_row->>'digest'
        and r.base_commit=check_row->>'base' and (slot<>'tester' or r.status=check_row->>'status')) then
      raise exception '[INVALID_DELIVERY] 交付副本或验证回执不匹配';
    end if;
    for execution in select v from jsonb_array_elements(check_row->'runs') v loop
      if execution - array['command','status','exitCode','passed','failed']<>'{}'
        or coalesce(execution->>'command','') not in ('node --test','go test -json -count=1 -timeout=20s -vet=off .')
        or coalesce(execution->>'status','') not in ('passed','failed','manual')
        or (execution ? 'exitCode' and coalesce(execution->>'exitCode','') !~ '^[0-9]+$')
        or (execution->>'status'='passed' and execution->'exitCode' is distinct from '0')
        or (execution->>'status'<>'passed' and execution->'passed'<>'[]')
        or (execution->>'status'<>'failed' and execution->'failed'<>'[]')
        or (check_row->>'status'='passed' and execution->>'status'<>'passed')
        or exists(select 1 from jsonb_array_elements_text(execution->'passed'||execution->'failed') id
          where id !~ '^AC[1-9][0-9]{0,5}(V[1-9][0-9]{0,5})?$') then
        raise exception '[INVALID_DELIVERY] 验证用例或退出值无效';
      end if;
    end loop;
    if record ? 'reviewed' then
      select c into ref from jsonb_array_elements(old->'messages') with ordinality m(v,n),
        jsonb_array_elements(v#>'{delivery,checks}') c where old->'stages'->(v->>'stageIndex')::int->>'slot'='coder'
        and c->'target'=check_row->'target' order by n desc limit 1;
      if ref is null or ref->'artifact'<>check_row->'artifact' or ref->'diffDigest'<>check_row->'diffDigest'
        or (record->'reviewed'='true' and position(check_row->>'diffDigest' in coalesce(item#>>'{nodeOutput,body}',''))=0) then
        raise exception '[INVALID_DELIVERY] 评审差异与研发交付不一致';
      end if;
    end if;
  end loop;
end$$;
revoke all on function private.collab_delivery_record(bigint,jsonb,jsonb,jsonb) from public,anon,authenticated;

alter function private.collab_guard(bigint,bigint,jsonb,jsonb,boolean) rename to collab_guard_before_delivery;
create function private.collab_guard(t bigint, actor bigint, old jsonb, body jsonb, leased boolean)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare item jsonb; history jsonb;
begin
  if jsonb_path_exists(body,'$.messages[*].delivery') or coalesce(jsonb_path_exists(old,'$.messages[*].delivery'),false) then
    if old is null or octet_length(body::text)>4194304 or exists(
      select 1 from jsonb_array_elements(old->'messages') with ordinality m(v,n)
      where v is distinct from body->'messages'->(n::int-1)) then
      raise exception '[HISTORY_CHANGED] 协作历史不可覆盖';
    end if;
    perform private.workflow_scan_safe(body);
    for item in select v from jsonb_array_elements(body->'messages') with ordinality m(v,n)
      where n>jsonb_array_length(old->'messages') and v ? 'delivery' loop
      if not leased and not item#>'{delivery}' ? 'repairOf' then raise exception '[LEASE_REQUIRED] 交付记录需要执行租约'; end if;
      perform private.collab_delivery_record(t,old,body,item);
    end loop;
    select jsonb_agg(v-'delivery' order by n) into history from jsonb_array_elements(old->'messages') with ordinality m(v,n);
    old := jsonb_set(old,'{messages}',coalesce(history,'[]'));
    select jsonb_agg(v-'delivery' order by n) into history from jsonb_array_elements(body->'messages') with ordinality m(v,n);
    body := jsonb_set(body,'{messages}',coalesce(history,'[]'));
  end if;
  perform private.collab_guard_before_delivery(t,actor,old,body,leased);
end$$;
revoke all on function private.collab_guard(bigint,bigint,jsonb,jsonb,boolean) from public,anon,authenticated;
