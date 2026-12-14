-- Security section 103: tt_duties (teacher timetable non-class cells). Run in the SQL Editor AFTER private/tt_duties_install.sql.
-- One block; it ends with an error on purpose that lists PASS / FAIL and rolls everything back.
do $$
declare r text := ''; v int; v_t uuid; v_p uuid;
begin
  select id into v_t from public.profiles where role = 'teacher' limit 1;
  select id into v_p from public.profiles where role = 'parent' limit 1;
  r := r || case when (select relrowsecurity from pg_class where oid = 'public.tt_duties'::regclass) then 'PASS' else 'FAIL' end || ' 1 RLS on' || chr(10);
  r := r || case when not has_table_privilege('anon', 'public.tt_duties', 'select') then 'PASS' else 'FAIL' end || ' 2 anon cannot read' || chr(10);
  r := r || case when not has_table_privilege('authenticated', 'public.tt_duties', 'insert') and not has_table_privilege('authenticated', 'public.tt_duties', 'update')
    and not has_table_privilege('authenticated', 'public.tt_duties', 'delete') then 'PASS' else 'FAIL' end || ' 3 no direct writes' || chr(10);
  r := r || case when exists (select 1 from pg_trigger where tgrelid = 'public.tt_duties'::regclass and tgname = 'zz_readonly_guard') then 'PASS' else 'FAIL' end || ' 4 readonly guard' || chr(10);
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v from public.tt_duties;
  r := r || case when v > 0 then 'PASS' else 'FAIL' end || ' 5 teacher reads rows (' || v || ')' || chr(10);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_p, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v from public.tt_duties;
  r := r || case when v = 0 then 'PASS' else 'FAIL' end || ' 6 parent reads 0 rows' || chr(10);
  reset role;
  raise exception 'ROLLED BACK%', chr(10) || r;
end $$;
