-- Validate the same public, schemaVersion=1 wire format on every write (including direct RPC callers).
create function private.workflow_safe_text(v text) returns boolean language sql immutable strict set search_path=pg_catalog as $$
 select v !~* $re$(-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|\m(sk-|pk_live_|rk_live_|gh[pousr]_|github_pat_|glpat-|xox[baprs]-|AKIA|ASIA|AIza|eyJ)[A-Za-z0-9_.-]{10,}|\mbearer\s+[A-Za-z0-9._~+/=-]{8,}|[a-z]+://[^ /@:]+:[^ /@]+@)$re$
 and v !~* $re$(api[_-]?key|access[_-]?token|refresh[_-]?token|lease[_-]?(token|secret)|auth[_-]?token|private[_-]?key|password|passwd|authorization|密码|密钥|访问令牌)["']?\s*[:=：]\s*["']?[a-z0-9_./+=-]{4,}$re$
 and v !~* $re$(file://|(^|[^a-z0-9._-])/(Users|home|private|var|tmp|Volumes|etc|root|mnt|opt|proc|sys|srv)/[^[:space:]]+|[A-Z]:[\\/]|\\\\[^\s]+\\)$re$
 and v !~* $re$(spaceKey|gitScope|repoIdentity|deviceConfig|leaseSecret|leaseToken|worktreePath|directoryId)["']?\s*[:=]\s*[^ ,}]+|railmark\.workflow\.v1:desktop:$re$
 and v !~ $re$(^|\n)\s*(diff --git \S+ \S+|@@ -[0-9]+|--- [ab]/|\+\+\+ [ab]/|stdout:|stderr:|TAP version [0-9]+|Traceback \(most recent call last\)|at .+:[0-9]+:[0-9]+|panic: |goroutine [0-9]+ \[|\$ (npm|pnpm|yarn|git|go|node|cargo|pytest) |Command failed:|FAIL |PASS )$re$
 and v !~ $re$((^|\n)\s*(export )?(async )?(function|class|interface|const|let|import|package|func|def) [A-Za-z_$][A-Za-z0-9_$]*[ ({:=<]|```[^`]*```)$re$
$$;
create function private.workflow_dto(v jsonb, typ text) returns void language plpgsql immutable set search_path=pg_catalog as $$
declare fmt text; field text; k text; val jsonb; spec text; s text; n numeric;
begin
 if typ like 'array.%' then
   if jsonb_typeof(v)<>'array' then raise exception '[INVALID_DTO] 数组格式错误'; end if;
   for val in select value from jsonb_array_elements(v) loop perform private.workflow_dto(val,substr(typ,7)); end loop;
   return;
 elsif typ like 'map.%' then
   if jsonb_typeof(v)<>'object' then raise exception '[INVALID_DTO] 映射格式错误'; end if;
   for k,val in select * from jsonb_each(v) loop
     if length(k) not between 1 and 256 or not private.workflow_safe_text(k) then raise exception '[INVALID_DTO] 无效映射键'; end if;
     if lower(k) ~ '^(lease_?(token|id|secret)|api_?key|access_?token|refresh_?token|private_?key|token_?hash|service_?role)$' then
       raise exception '[FORBIDDEN_SECRET_FIELD] 秘密字段不能用作映射键'; end if;
     if typ='map.targetActor' then
       begin
         if jsonb_typeof(k::jsonb)<>'array' or jsonb_array_length(k::jsonb)<>3 or k::jsonb->>0<>'project' then raise data_exception; end if;
         perform private.workflow_dto(k::jsonb->1,'id'); perform private.workflow_dto(k::jsonb->2,'token');
       exception when data_exception then raise exception '[INVALID_TARGET] 无效项目分组标识'; end;
       perform private.workflow_dto(val,'id');
     else
       perform private.workflow_dto(val,substr(typ,5));
     end if;
   end loop;
   return;
 end if;
 fmt:=case typ
 when 'policy' then 'workflow:?workflow actorIds:?array.id bindings:?map.id experts:?array.slot parallel:?bool capabilities:?map.text targetActors:?map.targetActor approvals:?map.uint'
 when 'record' then 'schemaVersion:id policy:policy job:?job run:?run previous:?array.run pending:?pending'
 when 'job' then 'id:?text label:text status:jobstatus at:text reason:?text'
 when 'run' then 'runId:?uuid plan:plan snapshot:snapshot snapshotHash:sha cursor:uint log:array.entry revision:?id'
 when 'plan' then 'teamId:id requirementId:id workflow:workflow name:text steps:array.step risk:risk skipped:array.text cloud:true targets:array.target pool:?array.id explicitReturns:bool'
 when 'step' then 'id:token slot:slot label:text actorId:?id rejectTo:?token wave:?uint targetActors:?map.targetActor approverId:?id inputs:?array.token capability:?text'
 when 'risk' then 'level:uint reasons:array.text multi:bool policy:policy'
 when 'target' then 'projectId:id directoryId:zero projectName:text branch:token group:token'
 when 'entry' then 'step:step round:id at:text kind:text by:text text:text output:?output contracts:?map.text approvedBy:?id product:?product check:?check findings:?array.finding resolutions:?map.text expert:?slot provider:?text model:?text evidence:?map.text operatorId:?id'
 when 'product' then 'target:target result:result check:?check'
 when 'result' then 'artifact:artifact digest:sha directory:empty branch:token baseCommit:oid summary:text changes:array.change moreChanges:bool'
 when 'change' then 'path:path status:changeStatus'
 when 'check' then 'artifact:artifact digest:sha base:oid status:status report:text diff:empty structured:?structured'
 when 'structured' then 'status:status passedCount:?uint failedCount:?uint cases:?array.testcase redacted:bool reason:?text'
 when 'testcase' then 'id:?text title:text passed:bool'
 when 'output' then 'kind:token producer:token round:id revision:?id contracts:?map.text items:array.item'
 when 'item' then 'id:token text:text'
 when 'finding' then 'id:token verdict:verdict reason:text'
 when 'pending' then 'contracts:?map.text approvedBy:?id text:text evidence:map.text resolutions:map.text'
 when 'source' then 'title:?text scope:?text implementation:?text acceptance:text children:array.child'
 when 'child' then 'id:id title:?text scope:?text implementation:?text acceptance:text'
 end;
 if fmt is not null then
   if jsonb_typeof(v)<>'object' then raise exception '[INVALID_DTO] % 不是对象',typ; end if;
   for field in select unnest(string_to_array(fmt,' ')) loop
     k:=split_part(field,':',1); spec:=split_part(field,':',2);
     if not v ? k and left(spec,1)='?' then continue; end if;
     if not v ? k then raise exception '[INVALID_DTO] % 缺少 %',typ,k; end if;
     perform private.workflow_dto(v->k,ltrim(spec,'?'));
   end loop;
   if exists(select 1 from jsonb_object_keys(v) key where position(' '||key||':' in ' '||fmt)=0 or key ~ '[ :?]') then
     raise exception '[INVALID_DTO] % 含非法字段',typ;
   end if;
   if typ='run' and v->>'snapshotHash' is distinct from private.workflow_hash_token(v->>'snapshot') then raise exception '[SNAPSHOT_MISMATCH] DTO 传输摘要错误'; end if;
   if typ='risk' and (v->>'level')::int not between 1 and 4 then raise exception '[INVALID_DTO] 风险级别必须介于 1 和 4'; end if;
   if typ='entry' and v ? 'findings' and (v->>'kind'<>'draft' or v#>>'{step,slot}'<>'tester') then raise exception '[INVALID_DTO] 测试发现不属于该事件'; end if;
   if typ='check' and v ? 'structured' and (v#>>'{structured,status}' is distinct from v->>'status' or
      (v->>'status'='passed' and (coalesce((v#>>'{structured,failedCount}')::int,0)>0 or
      exists(select 1 from jsonb_array_elements(v#>'{structured,cases}') c where c->'passed'='false')))) then
     raise exception '[INVALID_CHECK] 验证结果与报告不符'; end if;
   return;
 end if;
 if typ in ('id','uint','zero') or (typ='workflow' and jsonb_typeof(v)='number') then
   if jsonb_typeof(v)='number' then n:=(v::text)::numeric;
     if n=trunc(n) and n between (case when typ in ('id','workflow') then 1 else 0 end) and
       (case when typ='zero' then 0 else 9007199254740991 end) then return; end if; end if;
 elsif typ='bool' and jsonb_typeof(v)='boolean' or typ='true' and v='true' then return;
 elsif jsonb_typeof(v)='string' then
   s:=v#>>'{}';
   if typ='snapshot' then perform private.workflow_dto(s::jsonb,'source'); return; end if;
   if private.workflow_safe_text(s) and (case typ
     when 'text' then true when 'token' then length(trim(s)) between 1 and 256 and s !~ '[[:cntrl:]]'
     when 'empty' then s='' when 'uuid' then s ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     when 'artifact' then s ~ '^[0-9]{8}-[0-9]+$' when 'sha' then s ~ '^[0-9a-f]{64}$'
     when 'oid' then s ~ '^([0-9a-f]{40}|[0-9a-f]{64})$'
     when 'path' then length(s) between 1 and 512 and s=trim(s) and s !~ '(^[/~]|[/:]$|[:\\[:cntrl:]]|(^|/)\.{1,2}(/|$)|//)'
     when 'slot' then s in ('clarifier','spec_reviewer','architect','coder','contract','sql_review','tester','sre','custom','freeze','review')
     when 'changeStatus' then s ~ '^[A-Z?]{1,4}[0-9]{0,3}$' when 'status' then s in ('manual','failed','passed')
     when 'jobstatus' then s in ('queued','running','interrupted') when 'verdict' then s in ('supported','failed','unverified')
     when 'workflow' then s in ('full','light','signed','clarify') else false end) then return; end if;
 end if;
 raise exception '[INVALID_DTO] 字段类型或值不符合 %',typ;
end $$;
alter function private.workflow_validate_body(bigint,text,bigint,text) rename to workflow_validate_envelope;
create function private.workflow_validate_body(p_team_id bigint,p_key text,p_req_id bigint,p_body text) returns jsonb
language plpgsql immutable set search_path=pg_catalog as $$
declare v jsonb:=private.workflow_validate_envelope(p_team_id,p_key,p_req_id,p_body);
begin
 if p_req_id is null then perform private.workflow_dto(v-'schemaVersion','policy'); else perform private.workflow_dto(v,'record'); end if;
 return v;
end $$;
revoke all on function private.workflow_safe_text(text),private.workflow_dto(jsonb,text),private.workflow_validate_body(bigint,text,bigint,text) from public,anon,authenticated;
