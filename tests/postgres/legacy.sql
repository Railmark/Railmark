-- Reserve negative IDs for a team created before the planning migration.
insert into auth.users values('00000000-0000-0000-0000-000000000009');
insert into teams(id,name,created_by) overriding system value values(-1,'历史','00000000-0000-0000-0000-000000000009');
insert into versions(id,team_id,name) overriding system value values(-1,-1,'V0');
insert into team_actors(id,team_id,kind,display_name) overriding system value values(-1,-1,'human','小林'),(-2,-1,'human','小林');
insert into requirements(id,team_id,version_id,issue_key,assignee,title,direction) overriding system value
 values(-1,-1,-1,'RM-1','小林','旧需求','  支付 ');
insert into requirements(id,team_id,version_id,issue_key,parent_id,title,direction) overriding system value
 values(-2,-1,-1,'RM-2',-1,'旧子任务','支付');
insert into projects(id,team_id,name) overriding system value values(-1,-1,'仓库');
insert into deliveries(team_id,requirement_id,project_id,group_name,branch) values(-1,-1,-1,'frontend','fix/refund');
insert into requirement_logs(team_id,requirement_id,kind,text) values(-1,-1,'note','旧日志');
