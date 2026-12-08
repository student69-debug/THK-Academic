-- Run in the SQL Editor AFTER db/migrations/20261208200000_push_app_routing.sql. One block; it ends with an error ON PURPOSE
-- that lists PASS / FAIL and undoes every test row. Same checks as security-check.sql section 76.
-- 76. THK-Academic app notifications (8 Dec 2026, migration push_app_routing): push_subs.app life | academic,
--     a #/sv… notification goes to the person's academic devices (else Student Life), the rest only to Student Life devices
do $pa$
declare r text := ''; v_t uuid; v_par uuid; ok boolean; a text;
  ep text := 'https://fcm.googleapis.com/fcm/send/sec-check-'; k text := repeat('A', 87); au text := repeat('B', 22);
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'push_subs' and column_name = 'app') then
    r := r || chr(10) || concat_ws(' | ', 'skipped: push_app_routing not installed', 'PASS', ''); raise exception 'push_app_routing is not installed yet'; end if;
  select id into v_t from public.profiles where role = 'teacher' limit 1;
  select id into v_par from public.profiles where role = 'parent' limit 1;
  delete from public.push_subs where user_id = v_t;
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.push_subscribe(ep || 'life-0001', k, au, 'sec', 'life');
  perform public.push_subscribe(ep || 'acad-0001', k, au, 'sec', 'academic');
  begin perform public.push_subscribe(ep || 'bad-00001', k, au, 'sec', 'other'); ok := false; exception when others then ok := true; end;
  reset role;
  r := r || chr(10) || concat_ws(' | ', 'teacher saves a life and an academic device; unknown app refused',
    case when ok and (select count(*) from public.push_subs where user_id = v_t and app in ('life','academic')) = 2 then 'PASS' else 'FAIL' end, '');
  delete from private.push_queue where user_id = v_t and sent_at is null;
  perform private.push_notify(array[v_t], 'sec', 'sec', '#/sv/x', 'sec');
  perform private.push_notify(array[v_t], 'sec', 'sec', '#/apps/leave', 'sec');
  r := r || chr(10) || concat_ws(' | ', '#/sv → academic only, other pages → life only (one row each)',
    case when (select string_agg(app || ':' || url, ',' order by url) from private.push_queue where user_id = v_t and tag = 'sec') = 'life:#/apps/leave,academic:#/sv/x' then 'PASS' else 'FAIL' end,
    (select string_agg(app || ':' || url, ',' order by url) from private.push_queue where user_id = v_t and tag = 'sec'));
  delete from public.push_subs where user_id = v_t and app = 'academic';
  perform private.push_notify(array[v_t], 'sec', 'sec', '#/sv/y', 'sec2');
  select string_agg(app, ',') into a from private.push_queue where user_id = v_t and tag = 'sec2';
  r := r || chr(10) || concat_ws(' | ', 'no academic device → #/sv goes to Student Life', case when a = 'life' then 'PASS' else 'FAIL' end, coalesce(a, 'none'));
  if v_par is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', v_par, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.push_subscribe(ep || 'par-00001', k, au, 'sec', 'academic'); ok := false; exception when insufficient_privilege then ok := true; end;
    reset role;
    r := r || chr(10) || concat_ws(' | ', 'parent account cannot save a THK-Academic device', case when ok then 'PASS' else 'FAIL' end, '');
  end if;
  select 'push_subscribe(5) / push_test(text) definer + search_path, no anon; old versions gone | ' ||
    case when bool_and(p.prosecdef and 'search_path=""' = any(p.proconfig) and not has_function_privilege('anon', p.oid, 'execute'))
      and to_regprocedure('public.push_subscribe(text,text,text,text)') is null and to_regprocedure('public.push_test()') is null then 'PASS' else 'FAIL' end into a
    from pg_proc p where p.oid in ('public.push_subscribe(text,text,text,text,text)'::regprocedure, 'public.push_test(text)'::regprocedure);
  r := r || chr(10) || a;
  r := r || chr(10) || concat_ws(' | ', 'push_take not callable by users', case when not has_function_privilege('authenticated', 'public.push_take()', 'execute') and not has_function_privilege('anon', 'public.push_take()', 'execute') then 'PASS' else 'FAIL' end, '');
  raise exception 'ROLLED BACK (nothing saved). Results:%', r;
end $pa$;
