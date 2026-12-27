create function private.collab_plan(t bigint, actor bigint, old jsonb, body jsonb)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  plan jsonb := body->'workflowSnapshot'; risk jsonb := plan->'risk'; stages jsonb := body->'stages';
  node jsonb; pos int; assigned jsonb;
begin
  if old is not null then
    if old->'creatorActorId' is distinct from body->'creatorActorId' or old->'workflowSnapshot' is distinct from plan then
      raise exception '[INVALID_SESSION] 不可改写会话发起人或编排快照';
    end if;
    return;
  end if;
  if plan is null and not body ? 'creatorActorId' then
    if exists(select 1 from jsonb_array_elements(stages) s where s - array['title','slot','actorId'] <> '{}') then
      raise exception '[INVALID_SESSION] 节点缺少编排快照';
    end if;
    return;
  end if;
  if body->'creatorActorId' is distinct from to_jsonb(actor)
    or jsonb_typeof(plan) is distinct from 'object'
    or plan - array['version','name','skipped','skippedIds','risk','pool','targetDigest','cloud','allowInvites','allowGuestBots'] <> '{}'
    or (plan ? 'allowGuestBots' and jsonb_typeof(plan->'allowGuestBots')<>'boolean')
    or coalesce(plan->>'version','') !~ '^[0-9a-f]{64}$' or coalesce(plan->>'targetDigest','') !~ '^[0-9a-f]{64}$'
    or plan->'cloud' is distinct from 'true' or (plan ? 'allowInvites' and jsonb_typeof(plan->'allowInvites')<>'boolean')
    or jsonb_typeof(plan->'name') is distinct from 'string' or jsonb_typeof(plan->'skipped') is distinct from 'array'
    or jsonb_typeof(plan->'skippedIds') is distinct from 'array' or (plan ? 'pool' and jsonb_typeof(plan->'pool')<>'array')
    or jsonb_typeof(risk) is distinct from 'object' or risk - array['level','reasons','multi','policy'] <> '{}'
    or coalesce(risk->>'level','') !~ '^[1-4]$' or jsonb_typeof(risk->'multi') is distinct from 'boolean'
    or jsonb_typeof(risk->'reasons') is distinct from 'array' or jsonb_typeof(risk->'policy') is distinct from 'object'
    or (risk->'policy') - array['workflow','experts','parallel'] <> '{}'
    or jsonb_typeof(risk#>'{policy,experts}') is distinct from 'array'
    or jsonb_typeof(risk#>'{policy,parallel}') is distinct from 'boolean'
    or coalesce(risk#>>'{policy,workflow}','') not in ('light','full')
    or exists(select 1 from jsonb_array_elements(plan->'skipped'||plan->'skippedIds'||risk->'reasons'||risk#>'{policy,experts}') v
      where jsonb_typeof(v)<>'string')
    or not exists(select 1 from team_workflows where team_id=t and id=(body->>'workflowId')::bigint and enabled) then
    raise exception '[INVALID_SESSION] 协作发起人或工作流配置无效';
  end if;
  if exists(select 1 from jsonb_array_elements(plan->'pool') v where jsonb_typeof(v)<>'number'
    or not exists(select 1 from team_actors where team_id=t and id::text=v::text and enabled)) then
    raise exception '[INVALID_ACTOR] 候选成员不可用';
  end if;
  for pos in 0..jsonb_array_length(stages)-1 loop
    node := stages->pos;
    if node ? 'nodePolicy' then perform private.collab_node_policy(t,stages,node); end if;
    if jsonb_typeof(node->'id') is distinct from 'string' or btrim(node->>'id')=''
      or (select count(*) from jsonb_array_elements(stages) s where s->'id'=node->'id')<>1
      or jsonb_typeof(node->'title') is distinct from 'string' or jsonb_typeof(node->'slot') is distinct from 'string'
      or node->>'slot' not in ('clarifier','spec_reviewer','architect','coder','tester','sre','contract','sql_review','custom','freeze','review')
      or jsonb_typeof(node->'inputs') is distinct from 'array'
      or (node ? 'capability' and jsonb_typeof(node->'capability')<>'string')
      or (node ? 'wave' and coalesce(node->>'wave','') !~ '^[0-9]+$')
      or (node ? 'targetActors' and (jsonb_typeof(node->'targetActors')<>'object' or node->>'slot'<>'coder'))
      or exists(select 1 from jsonb_each(node->'targetActors') entry where not exists(
        select 1 from public.deliveries d where d.team_id=t and d.requirement_id=(body->>'requirementId')::bigint
        and entry.key::jsonb=jsonb_build_array('project',d.project_id,d.group_name)))
      or (node ? 'rejectTo' and not exists(select 1 from jsonb_array_elements(stages) with ordinality s(v,n)
        where v->'id'=node->'rejectTo' and (n<=pos or (node->>'slot'='freeze' and v->>'slot'='clarifier'))))
      or exists(select 1 from jsonb_array_elements(node->'inputs') i where not exists(
        select 1 from jsonb_array_elements(stages) with ordinality s(v,n)
        where v->'id'=i and n<=pos and (not node ? 'wave' or v->'wave' is distinct from node->'wave'))) then
      raise exception '[INVALID_SESSION] 编排节点或依赖无效';
    end if;
    for assigned in select node->'actorId' union all select node->'approverId' where node ? 'approverId'
      union all select value from jsonb_each(node->'targetActors') loop
      if jsonb_typeof(assigned) is distinct from 'number' or not exists(select 1 from team_actors a
        where a.team_id=t and a.enabled and a.id::text=assigned::text and (a.kind='bot' or exists(
          select 1 from team_members m where m.team_id=t and m.user_id=a.user_id)))
        or (node->>'slot'<>'freeze' and plan ? 'pool' and not plan->'pool' @> jsonb_build_array(assigned)) then
        raise exception '[INVALID_ACTOR] 节点成员不可用';
      end if;
    end loop;
    if node ? 'approverId' and (node->'approverId'=node->'actorId'
      or exists(select 1 from jsonb_each(node->'targetActors') where value=node->'approverId')
      or not exists(select 1 from team_actors where team_id=t and id::text=node->>'approverId' and kind='human')) then
      raise exception '[INVALID_ACTOR] 审批人须为独立真人';
    end if;
    if node->>'slot' in ('freeze','review') and not exists(select 1 from team_actors where team_id=t and id::text=node->>'actorId' and kind='human')
      then raise exception '[INVALID_ACTOR] 确认节点须由真人负责'; end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(stages) a, jsonb_array_elements(stages) b
    where (a->>'slot',b->>'slot') in (('clarifier','spec_reviewer'),('coder','tester'))
      and (a->'actorId' in (b->'actorId',b->'approverId') or a->'approverId' in (b->'actorId',b->'approverId')
        or exists(select 1 from jsonb_each(a->'targetActors') where value in (b->'actorId',b->'approverId')))) then
    raise exception '[INVALID_ACTOR] 评审与测试须独立';
  end if;
end$$;
revoke all on function private.collab_plan(bigint,bigint,jsonb,jsonb) from public,anon,authenticated;
create function private.collab_decision(t bigint, actor bigint, old jsonb, body jsonb, leased boolean)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  gate jsonb := old->'gate'; next_gate jsonb := body->'gate';
  pos int := (old->>'stageIndex')::int; node jsonb := old->'stages'->pos;
  dest int := (body->>'stageIndex')::int;
  count_new int := jsonb_array_length(body->'messages')-jsonb_array_length(old->'messages');
  last jsonb := body->'messages'->-1; prior jsonb := body->'messages'->-2;
  item jsonb;
begin
  if old is null then return; end if;
  if old ? 'workflowSnapshot' then perform private.collab_transition(t,actor,old,body,leased); end if;
  for item in select v from jsonb_array_elements(body->'messages') with ordinality m(v,n)
    where n>jsonb_array_length(old->'messages') loop
    if item ? 'transferTo' and (not leased or count_new<>2 or item<>prior or item->>'type'<>'human'
      or item - array['id','type','text','actorId','stageIndex','createdAt','transferTo'] <> '{}'
      or item->>'stageIndex' is distinct from pos::text or dest<>pos
      or gate->>'kind' is distinct from 'question' or gate ?| array['verification','contract','approval']
      or gate->>'ownerActorId' is distinct from actor::text or node->>'slot' in ('freeze','review')
      or exists(select 1 from jsonb_array_elements(old->'messages') m where m->'id'=gate->'id' and m ? 'questions')
      or jsonb_typeof(item->'transferTo') is distinct from 'number' or item->>'transferTo'=actor::text
      or not exists(select 1 from team_actors a join team_members m using(team_id,user_id)
        where a.team_id=t and a.enabled and a.kind='human' and a.id::text=item->>'transferTo'
          and private.collab_mentions(t,item->>'text')=array[a.id] and private.collab_transfer_allowed(t,old,a.id))
      or last->>'type' is distinct from 'question' or last->>'actorId' is distinct from actor::text
      or last->>'stageIndex' is distinct from pos::text or last->'text' is distinct from item->'text'
      or last - array['id','type','text','actorId','stageIndex','createdAt'] <> '{}'
      or next_gate is distinct from jsonb_build_object('id',last->'id','reason',item->'text','kind','question','ownerActorId',item->'transferTo')
      or (body - array['gate','messages','updatedAt','revision']) is distinct from
        (old - array['gate','messages','updatedAt','revision'])) then
      raise exception '[INVALID_TRANSFER] 仅当前责任人可转交普通确认门禁';
    end if;
    if item ? 'approvedNodeId' and (gate is not distinct from next_gate or gate->'approval' is distinct from 'true' or item<>last
      or item->'approvedNodeId' is distinct from node->'id' or item->>'type'<>'human'
      or item - array['id','type','text','actorId','stageIndex','createdAt','approvedNodeId'] <> '{}') then
      raise exception '[INVALID_APPROVAL] 审批记录与当前节点不一致';
    end if;
  end loop;
  if gate is not null and next_gate is not null and gate->'ownerActorId' is distinct from next_gate->'ownerActorId'
    and not (next_gate ? 'approval' or (count_new=2 and prior ? 'transferTo')) then
    raise exception '[INVALID_TRANSFER] 请使用明确的转交记录';
  end if;
  if next_gate ? 'approval' and (not node ? 'approverId' or next_gate->'approval' is distinct from 'true' or next_gate->>'kind'<>'question'
    or next_gate ?| array['contract','verification'] or next_gate->'ownerActorId' is distinct from node->'approverId'
    or dest<>pos or (gate is distinct from next_gate and (not leased or count_new<>2
      or last->>'type' is distinct from 'question' or last->'id' is distinct from next_gate->'id'
      or last->'actorId' is distinct from node->'actorId' or last->>'stageIndex' is distinct from pos::text
      or last->'text' is distinct from next_gate->'reason' or last ? 'questions'
      or prior->>'stageIndex' is distinct from pos::text or prior ?| array['consultationId','commentIndex','returnTo']
      or (prior->>'type' is distinct from 'summary' and (prior->>'type' is distinct from 'human' or gate is null))))) then
    raise exception '[INVALID_APPROVAL] 审批门禁无效';
  end if;
  if gate ? 'approval' and gate is distinct from next_gate then
    if not leased or next_gate is not null or count_new<>1 or last->>'type' is distinct from 'human'
      or last->>'actorId' is distinct from gate->>'ownerActorId' or last->>'stageIndex' is distinct from pos::text
      or body->'docs' is distinct from old->'docs' or coalesce(btrim(last->>'text'),'')=''
      or not ((last ? 'approvedNodeId' and (dest=pos+1 and body->>'status'='running' or
        dest=pos and pos=jsonb_array_length(body->'stages')-1 and body->>'status'='completed'))
        or (last ? 'returnTo' and dest<pos and body->>'status'='running' and node->'rejectTo'=body->'stages'->dest->'id')) then
      raise exception '[INVALID_APPROVAL] 请由指定审批人确认或退回';
    end if;
  elsif node ? 'approverId' and (dest>pos or (body->>'status'='completed' and old->>'status'<>'completed')) then
    raise exception '[INVALID_APPROVAL] 请先完成节点审批';
  end if;
end$$;
revoke all on function private.collab_decision(bigint,bigint,jsonb,jsonb,boolean) from public,anon,authenticated;
create or replace function private.collab_guard(t bigint, actor bigint, old jsonb, body jsonb, leased boolean)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  key text; item jsonb; i int; gate jsonb := old->'gate'; decision jsonb := body->'override'; req bigint := (body->>'requirementId')::bigint;
begin
  if jsonb_typeof(body) is distinct from 'object' or octet_length(body::text)>4194304
     or body - array['id','requirementId','requirementKey','name','workflowId','stages','stageIndex','status',
       'gate','messages','docs','comments','assets','updatedAt','revision','runId','override','creatorActorId','workflowSnapshot'] <> '{}'
     or coalesce(btrim(body->>'name'),'')='' or coalesce(body->>'status','') not in ('running','blocked','completed','failed')
     or jsonb_typeof(body->'stages') is distinct from 'array' or coalesce((body->>'stageIndex')::int,-1)<0
     or (body->>'stageIndex')::int >= jsonb_array_length(body->'stages')
     or (body->>'status'='blocked') <> (body ? 'gate') then
    raise exception '[INVALID_SESSION] 协作会话结构无效';
  end if;
  perform private.workflow_scan_safe(body);
  if body::text ~* $re$("((thinking|reasoning|source|sourcecode|delta|toolcalls|diffpreview|credentials|secret|token|local_only|events|raw|payload|visibility))"\s*:|local_only|thinking\.delta|stream\.delta|tool\.(start|update|end)|\x60\x60\x60|~~~|data:|sb_secret_|xai-|ya29\.|npm_|hf_|pypi-|(?:secret|password|token|cookie|api[-_ ]?key|client[-_ ]?secret|pwd|口令|凭据|密码|密钥)["']?\s*[:=：]|(?:^|\\n|")\s*(?:import|export|package|func|function|class|let|const|var|def|#include)\s+[a-zA-Z_$])$re$ then
    raise exception '[FORBIDDEN_CONTENT] 协作内容含本机明细、源码或凭据';
  end if;
  foreach key in array array['messages','docs','comments','assets'] loop
    if jsonb_typeof(body->key) is distinct from 'array' then raise exception '[INVALID_SESSION] 协作历史结构无效'; end if;
    if exists(select 1 from jsonb_array_elements(old->key) with ordinality e(v,n)
      where v is distinct from (body->key)->(n::int-1)) then
      raise exception '[HISTORY_CHANGED] 协作历史不可覆盖';
    end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(body->'stages') s where s - array['title','slot','actorId','id','inputs','wave','rejectTo','approverId','capability','targetActors','nodePolicy'] <> '{}')
    or exists(select 1 from jsonb_array_elements(body->'messages') m where m - array[
      'id','type','actorId','text','createdAt','options','unverifiedItems','docId','stageIndex','canceled','returnTo','commentIndex','contractApproval','reviewedDocId','retestBasis',
      'questions','questionDocId','answerTo','answers','consultationId','recipients','referenceId','batchEnd','transferTo','approvedNodeId','nodeOutput','reviewAction'] <> '{}')
    or exists(select 1 from jsonb_array_elements(body->'comments') c where c - array[
      'docId','anchor','text','actorId','createdAt'] <> '{}')
    or exists(select 1 from jsonb_array_elements(body->'assets') a where a - array['name','kind','url'] <> '{}')
    or exists(select 1 from jsonb_array_elements(body->'docs') d where d - array[
      'id','kind','version','title','summary','markdown','actorId','createdAt','baseline','acceptance','sourceAcceptanceHash','requirementDocId','planDocId','requirementRevision','retestRequired'] <> '{}')
    or exists(select 1 from jsonb_array_elements(body->'docs') d, jsonb_array_elements(d->'baseline') b
      where b - array['text','origin','revisedBy'] <> '{}')
    or (body->'gate') - array['id','kind','ownerActorId','reason','contract','verification','approval'] <> '{}'
    or decision - array['actorId','reason','gateId'] <> '{}' then
    raise exception '[FORBIDDEN_CONTENT] 协作内容包含未授权字段';
  end if;
  if exists(select 1 from jsonb_array_elements(body->'docs') d where jsonb_typeof(d->'markdown') is distinct from 'string')
     or exists(select 1 from jsonb_array_elements(body->'messages') m where jsonb_typeof(m->'text') is distinct from 'string')
     or exists(select 1 from jsonb_array_elements(body->'assets') a where coalesce(a->>'url','') !~ '^https://') then
    raise exception '[FORBIDDEN_CONTENT] 仅可共享纯文本和 HTTPS 资料链接';
  end if;
  perform private.collab_plan(t,actor,old,body);
  perform private.collab_decision(t,actor,old,body,leased);
  if old is null then
    if body->>'status'<>'running' or body ? 'override' or body->>'stageIndex'<>'0' or jsonb_array_length(body->'docs')<>0
      or jsonb_array_length(body->'messages')<>0 or jsonb_array_length(body->'comments')<>0 then
      raise exception '[INVALID_SESSION] 协作初始状态无效';
    end if;
  elsif (body->>'stageIndex')::int>(old->>'stageIndex')::int+1
    or (body->>'status'='completed' and (body->>'stageIndex')::int<>jsonb_array_length(body->'stages')-1) then
    raise exception '[INVALID_SESSION] 不可跳过前置节点';
  elsif gate is not null and gate=body->'gate' and body->'stageIndex' is distinct from old->'stageIndex' then
    raise exception '[GATE_LOCKED] 决策门未解除，不可变更当前阶段';
  elsif old->'stages' is distinct from body->'stages' or old->'workflowId' is distinct from body->'workflowId' then
    raise exception '[INVALID_SESSION] 编排配置已冻结';
  elsif not leased and (body - array['revision','name','updatedAt','comments','messages']) is distinct from
       (old - array['revision','name','updatedAt','comments','messages']) then
    raise exception '[LEASE_REQUIRED] 需要执行租约';
  end if;
  if body->>'status'='completed' and old->>'status'<>'completed' and
    exists(select 1 from jsonb_array_elements(body->'stages') s where s->>'slot'='tester') then
    select v into item from jsonb_array_elements(body->'docs') with ordinality d(v,n)
      where v->>'kind'='report' order by n desc limit 1;
    if not private.collab_report_current(body,item)
      then raise exception '[STALE_REPORT] 验收依据已变化，请重新测试'; end if;
  end if;
  if gate is not null and gate=body->'gate' and gate->>'ownerActorId' is distinct from actor::text
    and (old->'runId' is distinct from body->'runId' or old->'docs' is distinct from body->'docs') then
    raise exception '[GATE_DENIED] 请由当前责任人发起修订' using errcode='42501';
  end if;
  if gate is distinct from body->'gate' or old->'override' is distinct from decision then
    if decision is distinct from old->'override' then
      if gate->>'kind' is distinct from 'redteam' or (body ? 'gate' and not coalesce(body#>'{gate,approval}'='true',false))
        or (body->>'stageIndex')::int<>(old->>'stageIndex')::int+(case when body#>'{gate,approval}'='true' then 0 else 1 end) or decision->>'gateId' is distinct from gate->>'id'
        or decision->>'actorId' is distinct from actor::text or coalesce(btrim(decision->>'reason'),'')=''
        or not (private.is_team_admin(t) or exists(select 1 from public.requirements where team_id=t and id=req and product_actor_id=actor)) then
        raise exception '[OVERRIDE_DENIED] 仅管理员或产品确认人可裁定放行' using errcode='42501';
      end if;
    elsif gate is not null and gate->>'ownerActorId' is distinct from actor::text then
      raise exception '[GATE_DENIED] 仅指定责任人可拍板' using errcode='42501';
    elsif gate->>'kind'='redteam' and (body->>'stageIndex')::int>(old->>'stageIndex')::int then
      raise exception '[REDTEAM_LOCKED] 红队审核未通过';
    end if;
  end if;
  if body ? 'gate' and (coalesce(body#>>'{gate,kind}','') not in ('question','redteam','acceptance')
    or coalesce(body#>>'{gate,id}','')='' or not exists(select 1 from public.team_actors
       where team_id=t and id=(body#>>'{gate,ownerActorId}')::bigint and kind='human' and enabled)) then
    raise exception '[INVALID_GATE] 决策门责任人无效';
  end if;
  if not body ? 'workflowSnapshot' and exists(select 1 from jsonb_array_elements(body->'stages') s where not exists(
    select 1 from public.team_actors where team_id=t and id=(s->>'actorId')::bigint)) then raise exception '[INVALID_ACTOR] 阶段成员不属于当前团队'; end if;
  for i in coalesce(jsonb_array_length(old->'messages'),0)..jsonb_array_length(body->'messages')-1 loop
    item := body->'messages'->i;
    if coalesce(item->>'type','') not in ('human','plan','summary','failed','question')
       or coalesce(item->>'id','')='' or coalesce((item->>'stageIndex')::int,-1)<0
       or (item->>'stageIndex')::int >= jsonb_array_length(body->'stages')
       or (item->>'type'<>'human' and item->>'actorId' is distinct from body->'stages'->((item->>'stageIndex')::int)->>'actorId'
         and (item->>'type'<>'question' or item->>'actorId' is distinct from actor::text))
       or (item ? 'commentIndex' and (item->>'type' not in ('plan','failed','summary') or coalesce((item->>'commentIndex')::int,-1)<0
          or (item->>'commentIndex')::int>=jsonb_array_length(body->'comments')))
       or (item ? 'returnTo' and (item->>'type'<>'human' or item->>'returnTo' is distinct from body->>'stageIndex'
          or (item->>'returnTo')::int>(old->>'stageIndex')::int))
       or (item ? 'contractApproval' and (item->>'type'<>'human' or not leased or (body ? 'gate' and not coalesce(body#>'{gate,approval}'='true',false))
          or gate->>'ownerActorId' is distinct from actor::text or gate->>'kind' is distinct from 'question'
          or gate->>'contract' is distinct from item->>'contractApproval'
          or item->>'stageIndex' is distinct from old->>'stageIndex' or coalesce(item->>'contractApproval','') not in ('shared','delivery')
          or old->'stages'->((old->>'stageIndex')::int)->>'slot' is distinct from
            (case when item->>'contractApproval'='shared' then 'contract' else 'coder' end)))
       or (item->>'type'='human' and item->>'actorId' is distinct from actor::text)
       or (item->>'type'<>'human' and not leased)
       or (item->>'type'='summary' and jsonb_typeof(item->'unverifiedItems') is distinct from 'array') then
      raise exception '[INVALID_MESSAGE] 协作消息无效';
    end if;
    perform private.collab_discussion(t,actor,old,body,leased,item);
    perform private.collab_node_message(t,actor,old,body,leased,item);
  end loop;
  for i in coalesce(jsonb_array_length(old->'docs'),0)..jsonb_array_length(body->'docs')-1 loop
    item := body->'docs'->i;
    if coalesce(item->>'kind','') not in ('requirement','plan','report') or coalesce(item->>'id','')=''
       or coalesce(item->>'markdown','')='' or coalesce(item->>'actorId','')=''
       or (item->>'actorId' is distinct from body->'stages'->((old->>'stageIndex')::int)->>'actorId' and (
          ((body->'stageIndex' is distinct from old->'stageIndex' or body->'gate' is distinct from gate)
            and not private.collab_revisiting(old,body,actor))
          or not exists(select 1 from jsonb_array_elements(old->'docs') d where d->>'kind'=item->>'kind')
          or not exists(select 1 from jsonb_array_elements(body->'messages') with ordinality m(v,n)
            where n>jsonb_array_length(old->'messages') and v->>'type'='summary' and v->>'docId'=item->>'id'
              and v->>'actorId'=item->>'actorId' and (v->>'stageIndex')::int<(old->>'stageIndex')::int)))
       or (item->>'kind'='report' and position('未核对项' in item->>'markdown')=0)
       or item->>'version' is distinct from
       (select count(*)::text from jsonb_array_elements(body->'docs') with ordinality d(v,n)
        where n<=i+1 and v->>'kind'=item->>'kind') then
      raise exception '[INVALID_DOC] 文档版本无效';
    end if;
  end loop;
  perform private.collab_check_basis(old,body);
  for i in coalesce(jsonb_array_length(old->'comments'),0)..jsonb_array_length(body->'comments')-1 loop
    item := body->'comments'->i;
    if item->>'actorId' is distinct from actor::text or not exists(select 1 from jsonb_array_elements(body->'docs') d
      where d->>'id'=item->>'docId') then raise exception '[INVALID_COMMENT] 批注身份或文档无效'; end if;
  end loop;
end$$;
revoke all on function private.collab_guard(bigint,bigint,jsonb,jsonb,boolean) from public,anon,authenticated;
