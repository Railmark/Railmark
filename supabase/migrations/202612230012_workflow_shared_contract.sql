-- Every repository must attest to the same confirmed interface, including when
-- a client submits transitions without the renderer's contract editor.
create function private.workflow_contract_fields(raw text) returns jsonb
language plpgsql immutable set search_path=pg_catalog as $$
declare fields jsonb:='{}'; line text; pair text[];
begin
 for line in select regexp_split_to_table(coalesce(raw,''),E'\n') loop
   if line !~ '[^[:space:]]' then continue; end if;
   pair:=regexp_match(line,'^[[:space:]]*([a-zA-Z0-9_.-]+)[[:space:]]*:[[:space:]]*([^:]+)$');
   if pair is null or pair[2] !~ '[^[:space:]]' or fields ? pair[1] then raise exception '[CONTRACT_INVALID] 共享契约字段缺失或重复'; end if;
   fields:=fields||jsonb_build_object(pair[1],regexp_replace(pair[2],'^\s+|\s+$','','g'));
 end loop;
 if fields='{}' then raise exception '[CONTRACT_MISSING] 缺少共享契约'; end if;
 return fields;
end $$;

create function private.workflow_shared_contract() returns trigger language plpgsql set search_path=pg_catalog,public as $$
declare body jsonb; run jsonb; plan jsonb; events jsonb; entry jsonb; prior int:=0; pos int; contract_pos int; coder_pos int; shared jsonb; target jsonb; key text;
begin
 body:=new.body::jsonb; run:=body->'run'; plan:=run->'plan'; events:=run->'log';
 if run->>'runId' is null or coalesce(jsonb_array_length(plan->'targets'),0)<2 then return new; end if;
 if tg_op='UPDATE' and (old.body::jsonb)#>>'{run,runId}'=run->>'runId' then
   prior:=jsonb_array_length((old.body::jsonb)#>'{run,log}');
   if prior=jsonb_array_length(events) then return new; end if;
 end if;
 select min(n) filter(where s->>'slot'='coder'), min(n) filter(where s->>'slot'='contract' and
   (select count(*) from jsonb_array_elements(plan->'steps') v where v->>'slot'='contract')=1)
   into coder_pos,contract_pos from jsonb_array_elements(plan->'steps') with ordinality x(s,n);
 if coder_pos is null or contract_pos is null or contract_pos>=coder_pos then raise exception '[CONTRACT_MISSING] 多仓研发需要唯一的上游共享契约'; end if;
 for pos in prior..jsonb_array_length(events)-1 loop
   entry:=events->pos;
   if entry#>>'{step,slot}'='contract' and entry->>'kind'='proposal' then raise exception '[CONTRACT_MISSING] 共享契约需要人工确认'; end if;
   if entry->>'kind'<>'pass' then continue; end if;
   if entry#>>'{step,slot}'='contract' then perform private.workflow_contract_fields(entry->>'text'); end if;
   if entry#>>'{step,slot}'='coder' then
     select private.workflow_contract_fields(e->>'text') into shared from jsonb_array_elements(events) with ordinality x(e,n)
       where n<=pos and e->>'kind'='pass' and e#>>'{step,slot}'='contract' order by n desc limit 1;
     if shared is null then raise exception '[CONTRACT_MISSING] 共享契约尚未确认'; end if;
     for target in select jsonb_array_elements(plan->'targets') loop
       key:='["project",'||(target->>'projectId')||','||to_json(target->>'group')::text||']';
       if not private.workflow_contract_fields(entry->'contracts'->>key) @> shared then raise exception '[CONTRACT_MISMATCH] 各仓字段或类型不一致'; end if;
     end loop;
   end if;
 end loop;
 return new;
end $$;
create trigger workflow_shared_contract before insert or update of body on public.workflow_records for each row execute function private.workflow_shared_contract();
revoke all on function private.workflow_shared_contract(),private.workflow_contract_fields(text) from public,anon,authenticated;
