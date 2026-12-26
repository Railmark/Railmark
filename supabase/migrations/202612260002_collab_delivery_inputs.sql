-- Both stored and incoming entries are compared at write time. Older entries
-- omit the fingerprint on both sides, so their signatures still match.
create or replace function private.workflow_entry_sig(e jsonb) returns jsonb
language sql immutable set search_path = pg_catalog as $$
  select jsonb_build_array(e->>'kind', e#>>'{step,id}', e#>>'{step,slot}', e->>'round', e->>'operatorId', e->>'approvedBy',
    e#>>'{product,target,projectId}', e#>>'{product,target,group}', e#>>'{product,target,branch}',
    e#>>'{product,result,artifact}', e#>>'{product,result,digest}', e#>>'{product,result,baseCommit}',
    e#>>'{check,artifact}', e#>>'{check,digest}', e#>>'{check,base}', e#>>'{check,status}',
    e->>'collabInputHash');
$$;
