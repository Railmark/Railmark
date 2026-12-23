-- Zero is a policy override (use the node's role), never an executor ID.
-- Reuse the original validator for all keys and the rest of the document.
alter function private.workflow_dto(jsonb,text) rename to workflow_dto_v1;
create function private.workflow_dto(v jsonb, typ text) returns void
language plpgsql immutable set search_path=pg_catalog as $$
begin
 if typ='policy' and jsonb_typeof(v->'targetActors')='object' then
   v:=jsonb_set(v,'{targetActors}',coalesce((select jsonb_object_agg(key,case when value='0'::jsonb then '1'::jsonb else value end)
      from jsonb_each(v->'targetActors')),'{}'::jsonb));
 end if;
 perform private.workflow_dto_v1(v,typ);
end $$;
revoke all on function private.workflow_dto(jsonb,text) from public,anon,authenticated;
