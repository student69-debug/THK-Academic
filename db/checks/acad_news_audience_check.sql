-- security section 101: who sees each news. Run AFTER db/migrations/20261213050000_acad_news_audience.sql.
-- One block; ends with an error on purpose that lists PASS / FAIL and rolls everything back.
do $$
declare r text := '';
  a uuid;
  t uuid;
  p_in uuid;
  p_out uuid;
  g int;
  nid uuid := gen_random_uuid();
  n int;
  ok boolean;
begin
  select id into a from public.profiles where app_access->>'acad_admin' = 'true' and role not in ('pending', 'parent', 'security') limit 1;
  select id into t from public.profiles where role = 'teacher' and coalesce(app_access->>'acad_admin', '') <> 'true'
    and id not in (select user_id from public.acad_editors) limit 1;
  select l.user_id, s.grade into p_in, g from public.parent_links l join public.students s on s.id = l.student_id join public.profiles pr on pr.id = l.user_id
   where s.status = 'studying' and pr.role = 'parent' limit 1;
  select l.user_id into p_out from public.parent_links l join public.profiles pr on pr.id = l.user_id
   where pr.role = 'parent' and not exists (select 1 from public.parent_links l2 join public.students s2 on s2.id = l2.student_id
     where l2.user_id = l.user_id and s2.status = 'studying' and s2.grade = g) limit 1;
  perform set_config('role', 'authenticated', true);

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  begin perform public.acad_news_save(jsonb_build_object('id', gen_random_uuid(), 'title', 'x', 'aud_staff', false, 'aud_grades', '[]'::jsonb)); ok := false; exception when others then ok := true; end;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' nobody chosen refused' || chr(10);
  begin perform public.acad_news_save(jsonb_build_object('id', gen_random_uuid(), 'title', 'x', 'aud_staff', true, 'aud_grades', '[7]'::jsonb)); ok := false; exception when others then ok := true; end;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' grade 7 refused' || chr(10);
  perform public.acad_news_save(jsonb_build_object('id', nid, 'title', 'ข่าวนักเรียน', 'aud_staff', false, 'aud_grades', jsonb_build_array(g), 'notify', true));
  select count(*) into n from public.acad_news where id = nid and not aud_staff and aud_grades = array[g];
  r := r || case when n = 1 then 'PASS' else 'FAIL' end || ' students-only news saved (admin still sees it)' || chr(10);
  select count(*) into n from public.acad_notices where tag = 'news' and at > now() - interval '1 minute';
  r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' no staff notice for a students-only news' || chr(10);

  perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated')::text, true);
  select count(*) into n from public.acad_news where id = nid;
  r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' teacher does not see a students-only news' || chr(10);

  perform set_config('request.jwt.claims', json_build_object('sub', p_in, 'role', 'authenticated')::text, true);
  select count(*) into n from public.acad_news where id = nid;
  r := r || case when n = 1 then 'PASS' else 'FAIL' end || ' student of that grade sees it' || chr(10);
  select count(*) into n from public.acad_news where aud_grades = '{}';
  r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' student sees no staff-only news' || chr(10);
  begin perform public.acad_news_save(jsonb_build_object('id', gen_random_uuid(), 'title', 'x')); ok := false; exception when others then ok := true; end;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' student cannot post' || chr(10);

  if p_out is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', p_out, 'role', 'authenticated')::text, true);
    select count(*) into n from public.acad_news where id = nid;
    r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' student of another grade does not see it' || chr(10);
  end if;

  perform set_config('role', 'postgres', true);
  select bool_and(f.prosecdef and 'search_path=""' = any(f.proconfig) and not has_function_privilege('anon', f.oid, 'execute')) into ok
    from pg_proc f where f.proname in ('acad_my_grades', 'acad_news_save');
  r := r || case when ok then 'PASS' else 'FAIL' end || ' definer + search_path, no anon' || chr(10);
  raise exception 'ROLLED BACK%', chr(10) || r;
end $$;
