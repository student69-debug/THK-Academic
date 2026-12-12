-- THK-Academic lesson plans check (security section 92). Ends with an error on purpose: the message lists PASS / FAIL and everything is rolled back.
do $$
declare r text := ''; a uuid; c uuid; o uuid; d text; pid uuid; ok boolean; n int; v jsonb; e text;
begin
  select sp.user_id, sp.dept into a, d from public.ss_people sp join public.profiles p on p.id = sp.user_id
   where sp.dept is not null and p.role = 'teacher' and not coalesce((p.app_access->>'acad_admin')::boolean, false) limit 1;
  select p.id into c from public.profiles p where p.role = 'teacher' and p.id <> a and not coalesce((p.app_access->>'acad_admin')::boolean, false) limit 1;
  select p.id into o from public.profiles p where p.role = 'teacher' and p.id not in (a, c) and not coalesce((p.app_access->>'acad_admin')::boolean, false) limit 1;
  -- catalog
  select bool_and(pr.prosecdef and 'search_path=""' = any(pr.proconfig) and not has_function_privilege('anon', pr.oid, 'execute') and has_function_privilege('authenticated', pr.oid, 'execute'))
    into ok from pg_proc pr join pg_namespace s on s.oid = pr.pronamespace
   where s.nspname = 'public' and pr.proname in ('lp_save','lp_send','lp_check','lp_reopen','lp_checker_set','lp_settings_save','lp_overview','lp_inbox');
  r := r || case when ok then 'PASS' else 'FAIL' end || ' 8 RPCs definer, search_path, no anon' || chr(10);
  ok := not has_function_privilege('authenticated', 'private.lp_route(text,uuid)', 'execute') and not has_function_privilege('authenticated', 'private.lp_log(jsonb,text,text)', 'execute');
  r := r || case when ok then 'PASS' else 'FAIL' end || ' route / log helpers not callable by users' || chr(10);
  select bool_and(cl.relrowsecurity and not has_table_privilege('authenticated', cl.oid, 'insert') and not has_table_privilege('authenticated', cl.oid, 'update')
                  and not has_table_privilege('anon', cl.oid, 'select'))
    into ok from pg_class cl where cl.oid in ('public.lp_settings'::regclass, 'public.lp_checkers'::regclass, 'public.lp_plans'::regclass);
  r := r || case when ok then 'PASS' else 'FAIL' end || ' 3 tables RLS on, select only, no anon' || chr(10);
  ok := (select not public from storage.buckets where id = 'lesson-plans');
  r := r || case when ok then 'PASS' else 'FAIL' end || ' bucket private' || chr(10);
  ok := (select prosrc like '%(sv|tt|sub|lp|admins|academic)%' from pg_proc where proname = 'push_notify' and pronamespace = 'private'::regnamespace);
  r := r || case when ok then 'PASS' else 'FAIL' end || ' push_notify routes #/lp to THK-Academic' || chr(10);
  -- routing
  insert into public.lp_checkers (dept, user_id) values (d, c);
  ok := c = any(private.lp_route(d, a)) and not (c = any(private.lp_route(d, c)));
  r := r || case when ok then 'PASS' else 'FAIL' end || ' dept checker gets the plan, never their own' || chr(10);
  ok := coalesce(array_length(private.lp_route('ไม่มีกลุ่มนี้', a), 1), 0) > 0;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' dept without checkers → THK-Academic admins' || chr(10);
  -- teacher A saves + sends
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v := public.lp_save('{}'::jsonb); pid := (v->>'id')::uuid;
  begin perform public.lp_send(pid); e := 'sent'; exception when others then e := sqlerrm; end;
  r := r || case when e like '%แนบไฟล์%' then 'PASS' else 'FAIL' end || ' cannot send without a PDF' || chr(10);
  begin perform public.lp_save(jsonb_build_object('files', jsonb_build_array(jsonb_build_object('path', pid || '/x.pdf', 'name', 'x.pdf', 'size', 1)))); e := 'saved';
  exception when others then e := sqlerrm; end;
  r := r || case when e like '%ไฟล์แนบไม่ถูกต้อง%' then 'PASS' else 'FAIL' end || ' file not in storage refused' || chr(10);
  reset role;
  update public.lp_plans set files = '[{"path":"x/y.pdf","name":"y.pdf","size":1}]' where id = pid;
  set local role authenticated;
  perform public.lp_send(pid);
  reset role;
  -- checker C
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  set local role authenticated;
  ok := (public.lp_inbox()->>'wait')::int >= 1 and (select count(*) from public.lp_plans where id = pid) = 1;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' checker sees the plan in รอฉันตรวจ' || chr(10);
  begin perform public.lp_check(pid, false, ''); e := 'returned'; exception when others then e := sqlerrm; end;
  r := r || case when e like '%เหตุผล%' then 'PASS' else 'FAIL' end || ' send back needs a reason' || chr(10);
  perform public.lp_check(pid, true, 'ดีมาก');
  begin perform public.lp_check(pid, true, ''); e := 'again'; exception when others then e := sqlerrm; end;
  r := r || case when e like '%ตรวจไปแล้ว%' then 'PASS' else 'FAIL' end || ' second check refused' || chr(10);
  reset role;
  -- other teacher O
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  set local role authenticated;
  ok := (select count(*) from public.lp_plans where id = pid) = 0;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' another teacher cannot read the plan' || chr(10);
  begin perform public.lp_checker_set(d, o, true); e := 'set'; exception when insufficient_privilege then e := 'refused'; end;
  r := r || case when e = 'refused' then 'PASS' else 'FAIL' end || ' teacher cannot choose checkers' || chr(10);
  begin perform public.lp_check(pid, true, ''); e := 'checked'; exception when others then e := sqlerrm; end;
  r := r || case when e like '%ไม่ได้เป็นผู้ตรวจ%' then 'PASS' else 'FAIL' end || ' non-checker cannot check' || chr(10);
  reset role;
  ok := (select status = 'passed' and checked_by = c from public.lp_plans where id = pid);
  r := r || case when ok then 'PASS' else 'FAIL' end || ' plan passed by the checker' || chr(10);
  raise exception 'ROLLED BACK%', chr(10) || r;
end $$;
