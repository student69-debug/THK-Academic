-- security section 99: own position (acad_profiles / acad_position_set). One block, ends with an error on purpose = rolled back.
do $$
declare r text := '';
  t uuid;
  e uuid;
  p uuid;
  x jsonb;
  n int;
  ok boolean;
begin
  select id into t from public.profiles where role = 'teacher' limit 1;
  select id into e from public.profiles where role = 'executive' limit 1;
  select id into p from public.profiles where role = 'parent' limit 1;
  perform set_config('role', 'authenticated', true);
  -- 1 teacher sets own position, history line written
  perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated')::text, true);
  x := public.acad_position_set('  ครู   ผู้สอน  ');
  select count(*) into n from public.acad_profiles where user_id = t and position = 'ครู ผู้สอน';
  r := r || case when n = 1 then 'PASS' else 'FAIL' end || ' teacher sets own (spaces tidied)' || chr(10);
  -- 2 no direct insert
  begin insert into public.acad_profiles (user_id, position) values (t, 'x'); ok := false; exception when others then ok := true; end;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' no direct insert' || chr(10);
  -- 3 too long refused
  begin perform public.acad_position_set(repeat('ก', 101)); ok := false; exception when others then ok := true; end;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' 101 chars refused' || chr(10);
  -- 4 executive may set own (readonly_guard allowlist)
  if e is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated')::text, true);
    begin perform public.acad_position_set('รองผู้อำนวยการ'); ok := true; exception when others then ok := false; end;
    r := r || case when ok then 'PASS' else 'FAIL' end || ' executive sets own' || chr(10);
  end if;
  -- 5 parent refused and reads 0 rows
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  begin perform public.acad_position_set('x'); ok := false; exception when others then ok := true; end;
  select count(*) into n from public.acad_profiles;
  r := r || case when ok and n = 0 then 'PASS' else 'FAIL' end || ' parent refused, reads 0' || chr(10);
  perform set_config('role', 'postgres', true);
  -- 6 catalog
  select f.prosecdef and 'search_path=""' = any(f.proconfig)
     and not has_function_privilege('anon', f.oid, 'execute') into ok from pg_proc f where proname = 'acad_position_set';
  select ok and c.relrowsecurity into ok from pg_class c where oid = 'public.acad_profiles'::regclass;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' definer, no anon, RLS on' || chr(10);
  raise exception 'ROLLED BACK%', chr(10) || r;
end $$;
