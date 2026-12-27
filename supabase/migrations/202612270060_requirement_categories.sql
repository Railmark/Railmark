-- Keep legacy uncategorized issues, keys, revisions and document snapshots intact.
alter table public.requirements
  drop constraint requirements_category_check,
  add constraint requirements_category_check
    check (category in ('', 'business', 'fix', 'technical', 'experience'));
