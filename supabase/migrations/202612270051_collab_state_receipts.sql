-- Record a state change applied through the existing requirement command.
-- A receipt cannot move the workflow cursor, approve a gate or edit a document.
alter function private.collab_guard(bigint,bigint,jsonb,jsonb,boolean) rename to collab_guard_before_state_receipts;
create function private.collab_guard(t bigint, actor bigint, old jsonb, body jsonb, leased boolean)
returns void language plpgsql set search_path=pg_catalog,public as $$
declare
  note jsonb := body#>'{messages,-1}';
  receipt jsonb := note->'stateApplication';
  prior jsonb;
  original jsonb := old#>'{workflowSnapshot,stateBinding}';
  source jsonb;
  node jsonb;
  idx int;
  history jsonb;
begin
  if jsonb_path_exists(body,'$.messages[*].stateApplication') or coalesce(jsonb_path_exists(old,'$.messages[*].stateApplication'),false) then
    if old is null or original is null or octet_length(body::text)>4194304
      or exists(select 1 from jsonb_array_elements(old->'messages') with ordinality m(v,n)
        where v is distinct from body->'messages'->(n::int-1))
      or exists(select 1 from jsonb_array_elements(body->'messages') with ordinality m(v,n)
        where n>jsonb_array_length(old->'messages') and v ? 'stateApplication' and n<>jsonb_array_length(body->'messages')) then
      raise exception '[INVALID_SESSION] 需求状态记录不可改写';
    end if;
    if receipt is not null and jsonb_array_length(body->'messages')>jsonb_array_length(old->'messages') then
      select v->'stateApplication' into prior from jsonb_array_elements(old->'messages') with ordinality m(v,n)
        where v ? 'stateApplication' order by n desc limit 1;
      select v into source from jsonb_array_elements(old->'messages') v where v->'id'=receipt->'messageId';
      idx := (source->>'stageIndex')::int;
      node := old->'stages'->idx;
      if not leased or old->>'status' not in ('blocked','completed')
        or (body-array['revision','updatedAt','messages']) is distinct from (old-array['revision','updatedAt','messages'])
        or body->'messages' is distinct from old->'messages'||note
        or note - array['type','id','text','actorId','createdAt','stageIndex','stateApplication'] <> '{}'
        or note->>'type' is distinct from 'human' or note->'actorId' is distinct from to_jsonb(actor)
        or note->'stageIndex' is distinct from old->'stageIndex'
        or note->>'text' is distinct from '需求状态已更新 · '|| (receipt->>'state')
        or coalesce(note->>'id','')='' or coalesce(note->>'createdAt','')=''
        or exists(select 1 from jsonb_array_elements(old->'messages') m where m->'id'=note->'id')
        or receipt - array['messageId','revision','state'] <> '{}' or source is null
        or receipt->'revision' is distinct from to_jsonb((coalesce(prior,original)->>'revision')::bigint+1)
        or receipt->'state' is distinct from old#>array['workflowSnapshot','onPassStates',node->>'id']
        or source->'actorId' is distinct from node->'actorId' or source->>'type' not in ('summary','human')
        or source ?| array['consultationId','reviewAction','intervention','returnTo','transferTo','commentIndex','stateApplication','advice']
        or (source->>'type'='human' and node->>'slot' not in ('review','freeze') and not source ? 'inputRevision')
        or idx>(old->>'stageIndex')::int or (idx=(old->>'stageIndex')::int and old->>'status'<>'completed')
        or not exists(select 1 from public.requirements r where r.team_id=t and r.id=(body->>'requirementId')::bigint
          and to_jsonb(r.revision)=receipt->'revision' and to_jsonb(r.state)=receipt->'state'
          and (private.is_team_admin(t) or actor in (r.product_actor_id,r.assignee_actor_id,r.engineer_id)))
        or (old->>'status'<>'completed' and exists(select 1 from jsonb_array_elements(old->'stages') st where st->>'slot' in ('coder','tester'))) then
        raise exception '[INVALID_SESSION] 状态更新记录与需求或已通过节点不一致';
      end if;
    end if;
    select jsonb_agg(v order by n) into history from jsonb_array_elements(old->'messages') with ordinality m(v,n) where not v ? 'stateApplication';
    old := jsonb_set(old,'{messages}',coalesce(history,'[]'));
    select jsonb_agg(v order by n) into history from jsonb_array_elements(body->'messages') with ordinality m(v,n) where not v ? 'stateApplication';
    body := jsonb_set(body,'{messages}',coalesce(history,'[]'));
  end if;
  perform private.collab_guard_before_state_receipts(t,actor,old,body,leased);
end$$;
revoke all on function private.collab_guard(bigint,bigint,jsonb,jsonb,boolean) from public,anon,authenticated;
