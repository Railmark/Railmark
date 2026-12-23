create function private.workflow_delivery_event(r public.workflow_trusted_receipts,e jsonb,plan jsonb,k text) returns void
language plpgsql set search_path=pg_catalog,public as $$
declare p public.workflow_trusted_receipts; chk public.workflow_trusted_receipts; obj jsonb; target jsonb; ref text;
 targets jsonb:=plan->'targets'; idkey text; slot text:=e#>>'{step,slot}'; human bigint;
begin
 if k='edit' then
   target:=e#>'{product,target}'; obj:=e#>'{product,result}';
   if not targets @> jsonb_build_array(target) or obj->>'branch' is distinct from target->>'branch' or
      jsonb_array_length(obj->'changes')=0 or e->'product' ? 'check' then raise exception '[INVALID_PRODUCT] 无效交付'; end if;
   r.project_id:=(target->>'projectId')::bigint; r.group_name:=target->>'group'; r.branch:=target->>'branch';
   r.artifact:=obj->>'artifact'; r.digest:=obj->>'digest'; r.base_commit:=obj->>'baseCommit';
   if exists(select 1 from public.workflow_trusted_receipts x where x.run_id=r.run_id and x.artifact=r.artifact
      and (x.project_id,x.group_name,x.branch) is distinct from (r.project_id,r.group_name,r.branch)) then
     raise exception '[INVALID_PRODUCT] 副本标识已跨目标使用'; end if;
   perform private.workflow_emit(r,'delivery_product'); return;
 end if;
 if k='verify' then
   obj:=e->'check';
   select * into p from public.workflow_trusted_receipts x where x.run_id=r.run_id and x.confirm_event_id=r.confirm_event_id and x.epoch=r.epoch
    and x.event_kind='delivery_product' and x.artifact=obj->>'artifact' and x.digest=obj->>'digest' and x.base_commit=obj->>'base' order by id desc limit 1;
   if not found or exists(select 1 from public.workflow_trusted_receipts x where x.run_id=r.run_id and x.event_kind in ('manual_delivery','delivery_product')
     and x.project_id=p.project_id and x.group_name=p.group_name and x.id>p.id) then raise exception '[RECEIPT_MISMATCH] 非当前交付'; end if;
   if obj->>'report' !~ '[^[:space:]]' then raise exception '[INVALID_CHECK] 验证报告不能为空'; end if;
   if obj->>'status'<>'failed' and exists(select 1 from public.workflow_trusted_receipts x where x.run_id=r.run_id and x.project_id=p.project_id
       and x.group_name=p.group_name and x.digest=p.digest and x.status='failed') then raise exception '[RECEIPT_DOWNGRADE] 失败的交付必须修复'; end if;
   r.project_id:=p.project_id; r.group_name:=p.group_name; r.branch:=p.branch;
   r.artifact:=p.artifact; r.digest:=p.digest; r.base_commit:=p.base_commit; r.status:=obj->>'status';
   perform private.workflow_emit(r,'verify_receipt'); return;
 end if;
 -- A target-less human delivery still needs an identifiable external change.
 if targets='[]' then targets:='[{}]'; end if;
 for target in select value from jsonb_array_elements(targets) loop
   r.project_id:=(target->>'projectId')::bigint; r.group_name:=target->>'group'; r.branch:=target->>'branch';
   select * into p from public.workflow_trusted_receipts x where x.run_id=r.run_id and x.confirm_event_id=r.confirm_event_id
     and x.project_id is not distinct from r.project_id and x.group_name is not distinct from r.group_name and x.branch is not distinct from r.branch
     and x.event_kind in ('delivery_product','manual_delivery') order by x.id desc limit 1;
   if slot='coder' then
     if p.event_kind='delivery_product' then
       if p.epoch<r.epoch then
         if exists(select 1 from public.workflow_trusted_receipts x where x.run_id=r.run_id and x.project_id=p.project_id and x.group_name=p.group_name and x.digest=p.digest and x.status='failed') then
           raise exception '[RECEIPT_DOWNGRADE] 请修复失败的交付'; end if;
         p.log_index:=r.log_index; p.epoch:=r.epoch; p.step_id:=r.step_id; p.round:=r.round; p.user_id:=r.user_id; p.lease_id:=r.lease_id;
         perform private.workflow_emit(p,'delivery_product');
       end if;
     else
       idkey:='["project",'||r.project_id||','||to_json(r.group_name)::text||']';
       ref:=coalesce(e->'evidence'->>idkey,case when jsonb_array_length(targets)=1 then e->>'text' end);
       if not private.workflow_reference(ref) or (p.epoch<r.epoch and p.receipt_json->>'reference'=ref) then raise exception '[DELIVERY_REFERENCE_MISSING] 需要明确的新人工交付凭据'; end if;
       r.receipt_json:=jsonb_build_object('reference',ref);
       perform private.workflow_emit(r,'manual_delivery');
     end if;
   else
     if p.id is null or p.epoch<>r.epoch then raise exception '[DELIVERY_MISSING] 缺少当前轮次交付'; end if;
     if slot='tester' and p.actor_id=r.actor_id then raise exception '[ACTOR_SEPARATION] 研发与测试需要独立成员'; end if;
     if p.event_kind='delivery_product' then
       select * into chk from public.workflow_trusted_receipts x where x.run_id=r.run_id and x.epoch=r.epoch and x.id>p.id and x.event_kind='verify_receipt'
        and x.project_id=p.project_id and x.group_name=p.group_name and x.artifact=p.artifact and x.digest=p.digest and x.base_commit=p.base_commit order by x.id desc limit 1;
       if not found or chk.status not in ('passed','manual') or (slot='tester' and (chk.step_id<>r.step_id or chk.round<>r.round)) then
         raise exception '[VERIFY_MISSING] 缺少当前测试轮次成功的验证依据'; end if;
     end if;
   end if;
 end loop;
 if slot='coder' then return; end if;
 r.project_id:=null; r.group_name:=null; r.branch:=null;
 if slot='tester' then perform private.workflow_emit(r,'tester_pass');
 elsif slot='review' then
   if not exists(select 1 from public.workflow_trusted_receipts x where x.run_id=r.run_id and x.epoch=r.epoch and x.confirm_event_id=r.confirm_event_id and x.event_kind='tester_pass'
    and not exists(select 1 from public.workflow_trusted_receipts later where later.run_id=x.run_id and later.id>x.id and later.event_kind in ('manual_delivery','delivery_product','verify_receipt','reject'))) then
    raise exception '[TESTER_PASS_MISSING] 缺少当前正式测试通过记录'; end if;
   perform private.workflow_emit(r,'review_decision');
 end if;
end $$;
revoke all on function private.workflow_delivery_event(public.workflow_trusted_receipts,jsonb,jsonb,text) from public,anon,authenticated;
