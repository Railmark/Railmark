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
  kind text;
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
  foreach kind in array array['business','fix','technical','experience'] loop
    rid := workspace_command(1,null,'category-'||kind,jsonb_build_object('kind','issue','input',
      item||jsonb_build_object('id',0,'category',kind,'bodyDocument',doc)));
    if not exists (select 1 from requirements where id=rid and category=kind and body_document=doc) then
      raise exception 'category % not preserved',kind;
    end if;
  end loop;
  begin
    perform workspace_command(1,null,'category-invalid',jsonb_build_object('kind','issue','input',
      item||jsonb_build_object('id',0,'category','unknown')));
    raise exception 'unknown category accepted';
  exception when check_violation then null;
  end;
end $$;
rollback;
