-- Formal actions use the existing session CAS and lease. Room messages remain
-- independent, immutable source evidence and never advance the cursor.
create function private.collab_assignment(t bigint, old jsonb, target bigint)
returns text language plpgsql stable set search_path=pg_catalog,public as $$
declare
  pos int := (old->>'stageIndex')::int;
  node jsonb := old->'stages'->pos;
  gate jsonb := old->'gate';
  field text := case when gate ? 'approval' then 'approverId' else 'actorId' end;
  stages jsonb := jsonb_set(old->'stages',array[pos::text,field],to_jsonb(target));
begin
  if gate is null or gate ?| array['contract','verification']
    or node->field is distinct from gate->'ownerActorId'
    or (field='actorId' and (node->>'slot' not in ('custom','sre','sql_review','review') or node#>'{nodePolicy,review}'='true'
      or exists(select 1 from jsonb_array_elements(old->'messages') m where m->'id'=gate->'id' and m ? 'questions')))
    or (old#>'{workflowSnapshot,pool}' is not null and not old#>'{workflowSnapshot,pool}' @> jsonb_build_array(target))
    or not exists(select 1 from team_actors a join team_members m using(team_id,user_id)
      where a.team_id=t and a.enabled and a.kind='human' and a.id=target and
        (field='approverId' or not node ? 'capability' or node->>'capability'=any(a.jobs)))
    or exists(select 1 from private.room_people(t,old->>'id',old) r where r.actor_id=target and r.invited)
    or exists(select 1 from deliveries d where d.team_id=t and d.requirement_id=(old->>'requirementId')::bigint
      and exists(select 1 from jsonb_array_elements(stages) n where n->>'slot'='coder')
      and not exists(select 1 from jsonb_array_elements(stages) with ordinality n(v,i) where v->>'slot'='tester' and i<=pos+1))
    or exists(select 1 from jsonb_array_elements(stages) a where a->'approverId'=a->'actorId'
      or exists(select 1 from jsonb_each(a->'targetActors') where value=a->'approverId'))
    or exists(select 1 from jsonb_array_elements(stages) a, jsonb_array_elements(stages) b
      where (a->>'slot',b->>'slot') in (('clarifier','spec_reviewer'),('coder','tester'))
        and (a->'actorId' in (b->'actorId',b->'approverId') or a->'approverId' in (b->'actorId',b->'approverId')
          or exists(select 1 from jsonb_each(a->'targetActors') where value in (b->'actorId',b->'approverId')))) then
    raise exception '[INVALID_ACTOR] 节点成员无法在当前团队执行，请重新选择';
  end if;
  return field;
end$$;
revoke all on function private.collab_assignment(bigint,jsonb,bigint) from public,anon,authenticated;

create function private.collab_intervention(t bigint, actor bigint, old jsonb, body jsonb, leased boolean)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  note jsonb := body#>'{messages,-1}';
  op jsonb := note->'intervention';
  kind text := op->>'kind';
  pos int := (old->>'stageIndex')::int;
  node jsonb := old->'stages'->pos;
  gate jsonb := old->'gate';
  prior jsonb;
  target bigint := (op->>'targetId')::bigint;
  field text;
  source private.collab_room_messages;
  expected jsonb;
  details jsonb;
  previous_file jsonb;
begin
  select m->'intervention' into prior from jsonb_array_elements(old->'messages') m where m->'id'=gate->'id';
  if op is null and prior->>'kind' is distinct from 'request' then return; end if;
  if not leased or not old ? 'workflowSnapshot' or old->>'status'='completed'
    or kind is null or kind not in ('assign','request','confirm','adopt','grant','revoke')
    or note - array['type','id','actorId','text','createdAt','stageIndex','intervention'] <> '{}'
    or note->>'type' is distinct from 'human' or note->'actorId' is distinct from to_jsonb(actor)
    or note->'stageIndex' is distinct from old->'stageIndex'
    or jsonb_typeof(note->'createdAt') is distinct from 'string' or coalesce(btrim(note->>'createdAt'),'')=''
    or jsonb_typeof(note->'id') is distinct from 'string' or coalesce(btrim(note->>'id'),'')=''
    or coalesce(btrim(note->>'text'),'')='' or length(note->>'text')>8000
    or exists(select 1 from jsonb_array_elements(old->'messages') m where m->'id'=note->'id')
    or exists(select 1 from private.collab_room_messages r where r.team_id=t and r.session_id=old->>'id' and r.id::text=note->>'id')
    or old->'messages'||jsonb_build_array(note) is distinct from body->'messages'
    or old#>>'{messages,-1,type}'='plan'
    or (prior->>'kind' is not distinct from 'request') <> (kind='confirm')
    or coalesce(gate->'ownerActorId',old->'creatorActorId') is distinct from to_jsonb(actor)
    or not exists(select 1 from private.room_people(t,old->>'id',old) r where r.actor_id=actor and not r.invited and r.human) then
    raise exception '[INVALID_INTERVENTION] 当前无法处理协作';
  end if;
  expected := jsonb_set(old,'{messages}',body->'messages');
  details := jsonb_build_object('kind',kind,'revision',body->'revision','requirementRevision',
    (select revision from requirements where team_id=t and id=(old->>'requirementId')::bigint));
  if kind in ('adopt','request','grant','revoke') then
    select * into source from private.collab_room_messages where team_id=t and session_id=old->>'id'
      and id::text=op->>'roomId' and collab_room_messages.kind=case when op->>'kind' in ('grant','revoke') then 'file' else 'message' end;
    if not found then raise exception '[INVALID_INTERVENTION] 原消息不可用'; end if;
    details := details||jsonb_build_object('roomId',source.id,'authorId',source.actor_id,'seq',source.seq);
  end if;
  if kind in ('grant','revoke') then
    select m into previous_file from jsonb_array_elements(old->'messages') with ordinality entries(m,n)
      where m->'stageIndex'=old->'stageIndex' and m#>>'{intervention,kind}' in ('grant','revoke')
        and m#>'{intervention,roomId}'=op->'roomId' order by n desc limit 1;
    if gate ?| array['approval','verification','contract'] or not exists(select 1 from team_actors a
        where a.team_id=t and a.id::text=node->>'actorId' and a.kind='bot' and a.enabled)
      or (kind='grant' and previous_file#>>'{intervention,kind}'='grant')
      or (kind='revoke' and (previous_file#>>'{intervention,kind}' is distinct from 'grant'
        or previous_file->'actorId' is distinct from to_jsonb(actor) or note->>'text' is distinct from source.body)) then
      raise exception '[INVALID_INTERVENTION] 附件授权无效';
    end if;
    details := details||jsonb_build_object('targetId',node->'actorId','name',source.body);
  elsif kind='assign' then
    if target is null or target=actor then raise exception '[INVALID_ACTOR] 改派成员无效'; end if;
    field := private.collab_assignment(t,old,target);
    details := details||jsonb_build_object('field',field,'from',actor,'targetId',target);
    expected := jsonb_set(expected,array['stages',pos::text,field],to_jsonb(target));
    expected := jsonb_set(expected,'{gate,ownerActorId}',to_jsonb(target));
  elsif kind='adopt' then
    if source.reply_to is null or note->>'text' is distinct from source.body
      or gate ?| array['approval','verification','contract'] or node->>'slot' in ('freeze','review','contract')
      or exists(select 1 from jsonb_array_elements(old->'messages') m where m#>>'{intervention,kind}'='adopt'
        and m#>'{intervention,roomId}'=op->'roomId') then
      raise exception '[INVALID_INTERVENTION] 当前无法采纳该回复';
    end if;
  elsif kind='request' then
    if old->>'status'='failed' or target is null or target=actor or not exists(
      select 1 from private.room_people(t,old->>'id',old) r where r.actor_id=target and r.human) then
      raise exception '[INVALID_ACTOR] 请指定一位其他团队成员';
    end if;
    details := details||jsonb_build_object('targetId',target,'quotedText',source.body);
    if gate is not null then details := details||jsonb_build_object('previousGate',gate); end if;
    expected := expected||jsonb_build_object('status','blocked','gate',jsonb_build_object(
      'id',note->'id','ownerActorId',target,'reason',note->'text','kind','question'));
  else
    if jsonb_typeof(op->'accepted') is distinct from 'boolean' then raise exception '[INVALID_INTERVENTION] 确认结果无效'; end if;
    details := details||jsonb_build_object('accepted',op->'accepted','requestId',gate->'id');
    if prior ? 'previousGate' then expected := jsonb_set(expected,'{gate}',prior->'previousGate');
    else expected := (expected-'gate')||'{"status":"running"}'; end if;
  end if;
  if op is distinct from details or expected-array['revision','updatedAt'] is distinct from body-array['revision','updatedAt'] then
    raise exception '[INVALID_INTERVENTION] 协作记录与当前节点不一致';
  end if;
end$$;
revoke all on function private.collab_intervention(bigint,bigint,jsonb,jsonb,boolean) from public,anon,authenticated;

-- The ordinary validator still checks the full snapshot. Project the audited
-- change as a single human note against the pre-action gate and assignments.
alter function private.collab_guard(bigint,bigint,jsonb,jsonb,boolean) rename to collab_guard_before_interventions;
create function private.collab_guard(t bigint, actor bigint, old jsonb, body jsonb, leased boolean)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  history jsonb;
  formal boolean := body#>'{messages,-1}' ? 'intervention' and
    jsonb_array_length(body->'messages')>coalesce(jsonb_array_length(old->'messages'),0);
begin
  if not jsonb_path_exists(body,'$.messages[*].intervention') and not coalesce(jsonb_path_exists(old,'$.messages[*].intervention'),false) then
    perform private.collab_guard_before_interventions(t,actor,old,body,leased);
    return;
  end if;
  if old is null or octet_length(body::text)>4194304 or exists(
    select 1 from jsonb_array_elements(old->'messages') with ordinality m(v,n)
      where v is distinct from body->'messages'->(n::int-1))
    or exists(select 1 from jsonb_array_elements(body->'messages') with ordinality m(v,n)
      where n>jsonb_array_length(old->'messages') and v ? 'intervention' and n<>jsonb_array_length(body->'messages')) then
    raise exception '[HISTORY_CHANGED] 协作历史不可覆盖';
  end if;
  perform private.workflow_scan_safe(body);
  if formal or exists(select 1 from jsonb_array_elements(old->'messages') m
    where m->'id'=old#>'{gate,id}' and m#>>'{intervention,kind}'='request') then
    perform private.collab_intervention(t,actor,old,body,leased);
  end if;
  select jsonb_agg(v-'intervention' order by n) into history from jsonb_array_elements(old->'messages') with ordinality m(v,n);
  old := jsonb_set(old,'{messages}',coalesce(history,'[]'));
  if formal then
    body := old || jsonb_build_object('updatedAt',body->'updatedAt','revision',body->'revision',
      'messages',old->'messages'||jsonb_build_array((body#>'{messages,-1}')-'intervention'));
  end if;
  select jsonb_agg(v-'intervention' order by n) into history from jsonb_array_elements(body->'messages') with ordinality m(v,n);
  body := jsonb_set(body,'{messages}',coalesce(history,'[]'));
  perform private.collab_guard_before_interventions(t,actor,old,body,leased);
end$$;
revoke all on function private.collab_guard(bigint,bigint,jsonb,jsonb,boolean) from public,anon,authenticated;

create function private.collab_intervention_event()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
declare
  note jsonb := new.snapshot#>'{messages,-1}';
begin
  if note ? 'intervention' and jsonb_array_length(new.snapshot->'messages')>jsonb_array_length(old.snapshot->'messages') then
    insert into collab_milestones(team_id,id,revision,actor_id,type,payload)
      values(new.team_id,new.id,new.revision,new.lease_actor,'intervention.'||(note#>>'{intervention,kind}'),note);
  end if;
  return new;
end$$;
revoke all on function private.collab_intervention_event() from public,anon,authenticated;
create trigger collab_intervention_event after update of snapshot on public.collab_sessions
  for each row execute function private.collab_intervention_event();
