-- This transaction is run only by the PGlite harness after the disposable team has been created.
do $$
declare address text;
begin
 insert into projects(team_id,name,canonical_remote)
 values(1,'QA repository','https://qa:sample@git.example.org:8443/Case/Web.git?token=sample#private')
 returning canonical_remote into address;
 if address<>'https://git.example.org:8443/Case/Web.git' then raise exception 'Project remote redaction failed';end if;
 begin
  insert into projects(team_id,name,canonical_remote) values(1,'Bad','/private/tmp/checkout');
  raise exception 'Local directory shared';
 exception when others then
  if sqlerrm<>'请填写远程仓库地址' then raise;end if;
 end;
end $$;
