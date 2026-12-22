do $$begin
 if (select count(*) from business_lines where team_id=-1 and name='支付')<>1 or
   (select count(*) from business_line_versions where team_id=-1)<>1 or
   (select count(*) from requirements where team_id=-1 and business_line_id is not null and assignee_actor_id is null)<>2 or
   not exists(select 1 from deliveries where requirement_id=-1 and branch='fix/refund') or
   not exists(select 1 from requirements where id=-1 and issue_key='RM-1' and latest_log='旧日志')
 then raise exception 'legacy migration mismatch';end if;
end $$;
-- Disposable PostgreSQL only. Emulate the JWT subject with separate authenticated roles.
insert into auth.users select ('00000000-0000-0000-0000-00000000000'||n)::uuid from generate_series(1,3)n;
set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
select create_team_with_owner('支付','RM','产品');
select workspace_command(1,null,'p','{"kind":"placeholder","displayName":"小林","email":"","targetSquadIds":[1]}');
insert into team_invites(team_id,role,token,target_actor_id,expires_at) values(1,'member','fixture',5,now()+interval '1 day');
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
select accept_team_invite('fixture','小林');
select workspace_command(1,null,'r','{"kind":"issue","input":{"id":0,"versionId":0,"assigneeActorId":5,"productActorId":1,"title":"退款"}}');
select workspace_command(1,3,'s','{"kind":"handoff","requirementId":1,"action":"submit","expectedRound":0,"summary":"重试",
 "questions":[{"id":"x","revision":0,"question":"上限","required":true},{"id":"y","revision":0,"question":"上限","required":true}]}');
do $$ begin
 begin
  perform workspace_command(1,4,'wrong','{"kind":"handoff","requirementId":1,"action":"return","expectedRound":1,"reason":"x"}');
  raise exception 'accepted wrong signer';
 exception when others then if sqlerrm not like '仅指定产品%' then raise;end if;end;
 begin
  perform workspace_command(1,4,'bad','{"kind":"line"}');
  raise exception 'accepted member admin';
 exception when others then if sqlerrm not like '仅管理员%' then raise;end if;end;
 begin
  update requirements set product_actor_id=5;
  raise exception 'direct update allowed';
 exception when insufficient_privilege then null;end;
end $$;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
select workspace_command(1,4,'back','{"kind":"handoff","requirementId":1,"action":"return","expectedRound":1,"reason":"补充",
 "questions":[{"id":"x","revision":1,"question":"上限","required":true,"answer":"3"},{"id":"y","revision":1,"question":"上限","required":true,"answer":"4","needsRevision":true}]}');
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
select workspace_command(1,5,'retry','{"kind":"handoff","requirementId":1,"action":"submit","expectedRound":1,"summary":"修改",
 "questions":[{"id":"y","revision":1,"question":"上限","suggestion":"5","required":true},{"id":"x","revision":1,"question":"上限","required":true}]}');
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$ declare h jsonb; c jsonb:='{"kind":"handoff","requirementId":1,"action":"confirm","expectedRound":2,
 "questions":[{"id":"x","revision":1,"question":"上限","required":true,"answer":"3"},{"id":"y","revision":2,"question":"上限","suggestion":"5","required":true,"answer":"5"}]}';
begin
 h:=planning_workspace(1)#>'{planning,handoffs,-1,questions}';
 if h#>>'{0,answerState}' is distinct from 'invalid' or h#>>'{1,answerState}' is distinct from 'draft' or h#>>'{1,answer}' is distinct from '3' then raise exception 'invalid answer carry-over %',h;end if;
 begin
  perform workspace_command(1,6,'invalid',jsonb_set(c,'{questions,1,revision}','1'));
  raise exception 'accepted stale question';
 exception when others then if sqlerrm not like '问题修订%' then raise;end if;end;
 perform workspace_command(1,6,'confirm',c);
 perform workspace_command(1,6,'confirm',c);
 if (select count(*) from handoff_events where body->>'status'='confirmed')<>1 then raise exception 'not idempotent';end if;
end $$;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
select workspace_command(1,7,'continue','{"kind":"handoff","requirementId":1,"action":"continue","expectedRound":2}');
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
do $$ begin
 if planning_workspace(1) is not null then raise exception 'cross-team read';end if;
 begin
  perform workspace_command(1,8,'wrong','{"kind":"batch","ids":[1]}');
  raise exception 'cross-team write';
 exception when others then if sqlerrm<>'非团队成员' then raise;end if;end;
end $$;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
select workspace_command(1,8,'v1','{"kind":"version","version":{"id":0,"name":"V1","state":"open","health":"on_track","startDate":"2027-01-04","releaseDate":"2027-01-15","description":""}}');
select workspace_command(1,9,'v2','{"kind":"version","version":{"id":0,"name":"V2","state":"open","health":"on_track","startDate":"2027-01-11","releaseDate":"2027-01-22","description":""}}');
select workspace_command(1,10,'l','{"kind":"line","line":{"id":0,"name":"支付","description":"","tone":"blue","ownerId":1}}');
select workspace_command(1,11,'g','{"kind":"goal","goal":{"versionId":1,"businessLineId":2,"goal":"重试","ownerId":5}}');
select workspace_command(1,12,'sub','{"kind":"child","input":{"parentId":1,"title":"入口","assigneeActorId":5,"parentRevision":2}}');
select workspace_command(1,13,'move','{"kind":"batch","ids":[1,2],"versionId":1,"businessLineId":2}');
do $$ declare c jsonb:='{"kind":"assign","save":[
 {"id":0,"role":"开发","actorId":5,"versionId":1,"percent":60,"startDate":"2027-01-04","endDate":"2027-01-15"},
 {"id":0,"role":"开发","actorId":5,"versionId":2,"percent":50,"startDate":"2027-01-11","endDate":"2027-01-22"}],"remove":[]}';
begin
 if (select count(*) from requirements where version_id=1 and business_line_id=2)<>2 then raise exception 'parent drift';end if;
 if (select goal from business_line_versions where version_id=1)<>'重试' then raise exception 'overwritten goal';end if;
 begin
  perform workspace_command(1,14,'over',c);raise exception 'accepted overload';
 exception when others then if sqlerrm not like '跨版本投入%' then raise;end if;end;
 if exists(select 1 from version_assignments) then raise exception 'partial staffing';end if;
 perform workspace_command(1,14,'override',c||'{"confirmOverload":true}');
 begin
  perform workspace_command(1,14,'stale',c||'{"confirmOverload":true}');raise exception 'stale override';
 exception when others then if sqlerrm not like '修订冲突%' then raise;end if;end;
end $$;
select workspace_command(1,15,'backlog','{"kind":"batch","ids":[1],"versionId":0}');
do $$ begin
 if exists(select 1 from requirements where version_id is not null) then raise exception 'not returned';end if;
 if (select count(*) from version_assignments)<>2 then raise exception 'lost staffing';end if;
end $$;
select workspace_command(1,16,'leave','{"kind":"depart","actorId":5,"replacementId":0,"date":"2027-01-05","transferAssignments":false}');
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
do $$ begin if planning_workspace(1) is not null then raise exception 'access not revoked';end if;end $$;

set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$ declare sid bigint;
begin
 sid:=workspace_command(1,null,'squad','{"kind":"squad","name":"支付","issuePrefix":"PAY","description":"","actorIds":[1,1]}');
 begin
  perform workspace_command(1,null,'bad-squad',jsonb_build_object('kind','squad','id',sid,'name','交易','issuePrefix','TRD','description','','actorIds',jsonb_build_array(1,-1)));
  raise exception 'invalid actor accepted';
 exception when others then if sqlerrm not like '成员不可用%' then raise;end if;end;
 if not exists(select 1 from team_squads where id=sid and name='支付') or
   (select count(*) from team_squad_actors where squad_id=sid)<>1 then raise exception 'partial squad mutation';end if;
end $$;
