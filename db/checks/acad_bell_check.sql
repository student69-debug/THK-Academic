-- THK-Academic bell sync check (security section 91). Run in the SQL Editor AFTER 20261211280000_acad_bell_sync.sql.
-- Ends with an error on purpose: the message lists PASS / FAIL and everything is rolled back.
do $$
declare r text := ''; t uuid; par uuid; n int; ok boolean; m jsonb;
begin
  select id into t from public.profiles where role = 'teacher' limit 1;
  select id into par from public.profiles where role = 'parent' limit 1;
  -- catalog
  select bool_and(p.prosecdef and 'search_path=""' = any(p.proconfig) and not has_function_privilege('anon', p.oid, 'execute') and has_function_privilege('authenticated', p.oid, 'execute'))
    into ok from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname in ('acad_bell_marks', 'acad_bell_mark', 'acad_bell_clear');
  r := r || case when ok then 'PASS' else 'FAIL' end || ' 3 functions definer, search_path, no anon' || chr(10);
  ok := (select relrowsecurity from pg_class where oid = 'private.acad_bell'::regclass) and not has_table_privilege('authenticated', 'private.acad_bell', 'select');
  r := r || case when ok then 'PASS' else 'FAIL' end || ' private.acad_bell RLS on, no user rights' || chr(10);
  -- behaviour as a teacher
  insert into public.notices (user_id, title, body, url, tag, at) values (t, 'x', 'x', '#/sv/x', 'sv-issue', now() - interval '1 min'), (t, 'y', 'y', '#/', 'leave-x', now() - interval '1 min');
  perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.acad_bell_mark('{"seen":{"sub":1},"at":"2026-12-11T00:00:00Z"}'::jsonb);
  m := public.acad_bell_marks();
  r := r || case when m->'seen'->>'sub' = '1' then 'PASS' else 'FAIL' end || ' teacher saves and reads own marks' || chr(10);
  n := public.acad_bell_clear(now());
  reset role;
  ok := not exists (select 1 from public.notices where user_id = t and tag like 'sv-%' and title = 'x') and exists (select 1 from public.notices where user_id = t and tag = 'leave-x' and title = 'y');
  r := r || case when ok and n >= 1 then 'PASS' else 'FAIL' end || ' clear removes only THK-Academic notices (Student Life notice kept)' || chr(10);
  -- parent refused
  if par is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', par, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.acad_bell_mark('{}'::jsonb); r := r || 'FAIL parent may save marks' || chr(10);
    exception when insufficient_privilege then r := r || 'PASS parent refused' || chr(10); end;
    reset role;
  end if;
  raise exception 'ROLLED BACK%', chr(10) || r;
end $$;
