-- Exercise the real mutation and workspace snapshot, without changing the handoff fixture.
begin;
do $$
declare
  doc text := '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"text"}]}]}';
  item jsonb := '{"id":0,"title":"Document","versionId":0,"state":"todo","priority":"medium","category":"business",
    "direction":"","assignee":"","labels":[],"background":"text","implementation":"","scope":"","acceptance":"","sourceUrl":""}';
  rid bigint;
  rev bigint;
  stored text;
begin
  rid := workspace_command(1,null,'doc-create',jsonb_build_object('kind','issue','input',item||jsonb_build_object('bodyDocument',doc)));
  select revision,body_document into strict rev,stored from requirements where id=rid;
  if stored is distinct from doc then raise exception 'document insert failed'; end if;
  doc := replace(doc,'"text":"text"', '"text":"text","marks":[{"type":"bold"}]');
  item := item || jsonb_build_object('id',rid,'revision',rev);
  perform workspace_command(1,null,'doc-style',jsonb_build_object('kind','issue','input',item||jsonb_build_object('bodyDocument',doc)));
  if (select revision from requirements where id=rid)<=rev then raise exception 'formatting must change revision'; end if;
  item := item || jsonb_build_object('revision',(select revision from requirements where id=rid),'priority','high');
  perform workspace_command(1,null,'doc-legacy',jsonb_build_object('kind','issue','input',item));
  if not exists (select 1 from jsonb_array_elements(planning_workspace(1)->'requirements') r
      where (r->>'id')::bigint=rid and r->>'body_document'=doc and r->>'priority'='high') then
    raise exception 'legacy edits must preserve body_document in snapshot';
  end if;
end $$;
rollback;
