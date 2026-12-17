-- Only network addresses belong in the team directory. Never include the original URL in an exception.
create function private.clean_project_remote() returns trigger language plpgsql set search_path=pg_catalog as $$
declare v text:=btrim(new.canonical_remote);
begin
 v:=regexp_replace(v,'[?#].*$','');
 if v ~* '^(https?|ssh)://' then
  v:=regexp_replace(v,'^([a-zA-Z]+://)[^/]*@','\1');
  if v !~* '^(https?|ssh)://[^/[:space:]]+/.+' then raise exception '仓库地址无效'; end if;
 elsif v<>'' then
  if v !~ '^git@' then v:=regexp_replace(v,'^[^/]*@',''); end if;
  if v !~ '^(git@)?(\[[0-9a-fA-F:]+\]|[[:alnum:]._-]+):[^[:space:]]+' or v ~ '^[a-zA-Z]:' then
   raise exception '请填写远程仓库地址';
  end if;
 end if;
 new.canonical_remote:=v;
 return new;
end $$;
revoke all on function private.clean_project_remote() from public;
create trigger clean_project_remote before insert or update of canonical_remote on public.projects
 for each row execute function private.clean_project_remote();
-- Sanitize credentials on existing network URLs without converting local directory names.
update public.projects set canonical_remote=canonical_remote
 where canonical_remote ~* '^(https?|ssh)://[^/[:space:]]+/.+' and canonical_remote ~ '[@?#]';
