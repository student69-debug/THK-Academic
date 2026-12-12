-- ผู้กำหนดเวลาส่ง check (security section 95). Ends with an error on purpose: PASS / FAIL listed, everything rolled back.
-- Run 12 Dec 2026 via execute_sql: 5 PASS.
do $$
declare r text := ''; a uuid; e text; ok boolean;
begin
  select p.id into a from public.profiles p where p.role = 'teacher' and not coalesce((p.app_access->>'acad_admin')::boolean, false) limit 1;
  select bool_and(pr.prosecdef and 'search_path=""' = any(pr.proconfig) and not has_function_privilege('anon', pr.oid, 'execute'))
    into ok from pg_proc pr join pg_namespace s on s.oid = pr.pronamespace where s.nspname = 'public' and pr.proname in ('lp_manager_set','lp_due_save');
  r := r || case when ok then 'PASS' else 'FAIL' end || ' definer, search_path, no anon' || chr(10);
  ok := not has_function_privilege('authenticated', 'private.lp_manager()', 'execute') and (select relrowsecurity from pg_class where oid = 'public.lp_managers'::regclass)
    and not has_table_privilege('authenticated', 'public.lp_managers', 'insert');
  r := r || case when ok then 'PASS' else 'FAIL' end || ' table RLS select only, helper not callable' || chr(10);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.lp_due_save('{"plan_due":"2026-12-31"}'); e := 'saved'; exception when insufficient_privilege then e := 'refused'; end;
  r := r || case when e = 'refused' then 'PASS' else 'FAIL' end || ' teacher without the right cannot set due dates' || chr(10);
  begin perform public.lp_manager_set(a, true); e := 'set'; exception when insufficient_privilege then e := 'refused'; end;
  r := r || case when e = 'refused' then 'PASS' else 'FAIL' end || ' teacher cannot grant the right' || chr(10);
  reset role;
  insert into public.lp_managers (user_id) values (a);
  set local role authenticated;
  perform public.lp_due_save('{"plan_due":"2026-12-31","post_due":"2027-03-31"}');
  begin perform public.lp_settings_save('{"term":"1/2570"}'); e := 'saved'; exception when insufficient_privilege then e := 'refused'; end;
  reset role;
  ok := (select plan_due = '2026-12-31' and post_due = '2027-03-31' and term = '2/2569' from public.lp_settings where id = 1);
  r := r || case when ok and e = 'refused' then 'PASS' else 'FAIL' end || ' manager sets both due dates, cannot change the term' || chr(10);
  raise exception 'ROLLED BACK%', chr(10) || r;
end $$;
