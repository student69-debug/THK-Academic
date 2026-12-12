-- แผนการสอน per ภาคเรียน + บันทึกหลังแผน check (security section 94). Run in the SQL Editor AFTER 20261212130000_lesson_plans_terms.sql.
-- Ends with an error on purpose: the message lists PASS / FAIL and everything is rolled back.
do $$
declare r text := ''; a uuid; c uuid; d text; pid uuid; qid uuid; ok boolean; n int; v jsonb; e text; t text;
  today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  select sp.user_id, sp.dept into a, d from public.ss_people sp join public.profiles p on p.id = sp.user_id
   where sp.dept is not null and p.role = 'teacher' and not coalesce((p.app_access->>'acad_admin')::boolean, false) limit 1;
  select p.id into c from public.profiles p where p.role = 'teacher' and p.id <> a and not coalesce((p.app_access->>'acad_admin')::boolean, false) limit 1;
  select term into t from public.lp_settings where id = 1;
  r := r || case when t ~ '^[12]/25[0-9]{2}$' then 'PASS' else 'FAIL' end || ' current term ' || coalesce(t, '-') || chr(10);
  select bool_and(pr.prosecdef and 'search_path=""' = any(pr.proconfig) and not has_function_privilege('anon', pr.oid, 'execute'))
    into ok from pg_proc pr join pg_namespace s on s.oid = pr.pronamespace
   where s.nspname = 'public' and pr.proname in ('lp_save','lp_send','lp_check','lp_reopen','lp_checker_set','lp_settings_save','lp_overview','lp_inbox');
  r := r || case when ok then 'PASS' else 'FAIL' end || ' RPCs definer, search_path, no anon' || chr(10);
  ok := not exists (select 1 from pg_proc where proname = 'lp_overview' and pg_get_function_identity_arguments(oid) = 'p_year integer');
  r := r || case when ok then 'PASS' else 'FAIL' end || ' old lp_overview(int) gone' || chr(10);
  insert into public.lp_checkers (dept, user_id) values (d, c);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.lp_save('{"kind":"post"}'::jsonb); e := 'saved'; exception when others then e := sqlerrm; end;
  r := r || case when e like '%แผนการสอนของภาคเรียนนี้ผ่านแล้ว%' then 'PASS' else 'FAIL' end || ' บันทึกหลังแผน refused before the plan passes' || chr(10);
  v := public.lp_save('{"kind":"plan"}'::jsonb); pid := (v->>'id')::uuid;
  r := r || case when v->>'term' = t and v->>'kind' = 'plan' then 'PASS' else 'FAIL' end || ' plan created for the current term' || chr(10);
  reset role;
  update public.lp_plans set files = '[{"path":"x/y.pdf","name":"y.pdf","size":1}]' where id = pid;
  set local role authenticated;
  perform public.lp_send(pid);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.lp_check(pid, true, 'ผ่าน');
  n := jsonb_array_length(public.lp_overview(t));
  r := r || case when n >= 1 then 'PASS' else 'FAIL' end || ' checker overview of the term: ' || n || ' rows' || chr(10);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v := public.lp_save('{"kind":"post"}'::jsonb); qid := (v->>'id')::uuid;
  r := r || case when v->>'kind' = 'post' and qid <> pid then 'PASS' else 'FAIL' end || ' บันทึกหลังแผน created after the plan passed (separate row)' || chr(10);
  reset role;
  update public.lp_plans set files = '[{"path":"x/z.pdf","name":"z.pdf","size":1}]' where id = qid;
  set local role authenticated;
  perform public.lp_send(qid);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  set local role authenticated;
  ok := (public.lp_inbox()->>'wait')::int >= 1;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' บันทึกหลังแผน waits on the same dept checker' || chr(10);
  ok := exists (select 1 from jsonb_array_elements(public.lp_overview(t)) x where x->>'user_id' = a::text and x->>'status' = 'passed' and x->>'post_status' = 'sent');
  r := r || case when ok then 'PASS' else 'FAIL' end || ' overview shows plan passed + post sent' || chr(10);
  reset role;
  -- reminders per kind
  delete from private.lp_reminded where day = today;
  update public.lp_settings set plan_due = today + 3, post_due = today + 7, remind = true where id = 1;
  n := private.lp_remind_due();
  ok := (select count(*) from private.lp_reminded where day = today) = 2 and not exists (select 1 from public.notices where user_id = a and tag = 'lp-remind' and at > now() - interval '1 minute');
  r := r || case when ok and n > 0 then 'PASS' else 'FAIL' end || ' reminders for both kinds (' || n || ' notices), sender of both not reminded' || chr(10);
  -- Drive name
  select app || ' › ' || year || ' › ' || room || ' › ' || file_name into e from public.drive_sync_target('lesson-plans', pid || '/q.pdf');
  update public.lp_plans set files = jsonb_build_array(jsonb_build_object('path', qid || '/q.pdf', 'name', 'บันทึก.pdf', 'size', 1)) where id = qid;
  select app || ' › ' || year || ' › ' || room || ' › ' || file_name into e from public.drive_sync_target('lesson-plans', qid || '/q.pdf');
  r := r || case when e like 'บันทึกหลังแผน › 25__ › %ภาค_\_%.pdf' then 'PASS' else 'FAIL' end || ' Drive folder: ' || coalesce(split_part(e, ' › ', 1) || ' › ' || split_part(e, ' › ', 2), '-') || ' (teacher name not printed)' || chr(10);
  raise exception 'ROLLED BACK%', chr(10) || r;
end $$;
