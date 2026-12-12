-- Security / behaviour check for migration acad_notices (section 97). Run in the SQL Editor AFTER the migration.
-- One block; it ends with an error on purpose so everything is rolled back. Read the PASS / FAIL lines in the error.
do $$
declare r text := ''; u uuid; ok boolean;
begin
  select id into u from public.profiles where role in ('teacher','grade_head','admin') limit 1;
  ok := (select relrowsecurity from pg_class where oid = 'public.acad_notices'::regclass);
  r := r || E'\n' || case when ok then 'PASS' else 'FAIL' end || ' 1 RLS on acad_notices';
  ok := not has_table_privilege('anon', 'public.acad_notices', 'select') and not has_table_privilege('authenticated', 'public.acad_notices', 'insert')
        and not has_table_privilege('authenticated', 'public.acad_notices', 'delete');
  r := r || E'\n' || case when ok then 'PASS' else 'FAIL' end || ' 2 anon no read, users no direct writes';
  ok := exists (select 1 from pg_trigger where tgrelid = 'public.acad_notices'::regclass and tgname = 'zz_readonly_guard')
        and position('''acad_notices''' in pg_get_functiondef('private.readonly_guard'::regproc)) > 0;
  r := r || E'\n' || case when ok then 'PASS' else 'FAIL' end || ' 3 readonly guard + executive allowlist';
  ok := (select prosecdef and 'search_path=""' = any(proconfig) from pg_proc where oid = 'private.push_notify'::regproc)
        and not has_function_privilege('authenticated', 'private.push_notify(uuid[],text,text,text,text)', 'execute')
        and (select prosecdef and 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.acad_bell_clear'::regproc)
        and not has_function_privilege('anon', 'public.acad_bell_clear(timestamptz)', 'execute');
  r := r || E'\n' || case when ok then 'PASS' else 'FAIL' end || ' 4 push_notify / acad_bell_clear definer, search_path, not callable by anon';
  perform private.push_notify(array[u], 'chk', 'chk', '#/academic', 'chk-acad');
  perform private.push_notify(array[u], 'chk', 'chk', '#/', 'chk-life');
  ok := (select count(*) from public.acad_notices where user_id = u and tag = 'chk-acad') = 1
        and (select count(*) from public.notices where user_id = u and tag = 'chk-acad') = 0;
  r := r || E'\n' || case when ok then 'PASS' else 'FAIL' end || ' 5 THK-Academic notice in acad_notices only (not in Student Life bell)';
  ok := (select count(*) from public.notices where user_id = u and tag = 'chk-life') = 1
        and (select count(*) from public.acad_notices where user_id = u and tag = 'chk-life') = 0;
  r := r || E'\n' || case when ok then 'PASS' else 'FAIL' end || ' 6 Student Life notice unchanged (notices only)';
  ok := not exists (select 1 from private.push_queue where tag = 'chk-acad' and app <> 'academic')
        and not exists (select 1 from private.push_queue where tag = 'chk-life' and app <> 'life');
  r := r || E'\n' || case when ok then 'PASS' else 'FAIL' end || ' 7 pushes only to that site''s devices';
  ok := not exists (select 1 from public.notices where url ~ '^#/(sv|tt|sub|lp|admins|academic)([/?]|$)');
  r := r || E'\n' || case when ok then 'PASS' else 'FAIL' end || ' 8 no THK-Academic notice left in Student Life''s inbox';
  ok := exists (select 1 from cron.job where jobname = 'purge-acad-notices' and active);
  r := r || E'\n' || case when ok then 'PASS' else 'FAIL' end || ' 9 purge job (30 days)';
  raise exception 'ROLLED BACK (nothing kept):%', r;
end $$;
