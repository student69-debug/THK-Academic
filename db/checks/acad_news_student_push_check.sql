-- security section 102: students' news notifications. Rolled back (ends with an error on purpose). Ran via execute_sql 13 Dec 2026: 5 PASS.
do $$
declare r text := ''; a uuid; p_in uuid; g int; nid uuid := gen_random_uuid(); n int; m int; ok boolean;
begin
  select id into a from public.profiles where app_access->>'acad_admin' = 'true' and role not in ('pending','parent','security') limit 1;
  select l.user_id, s.grade into p_in, g from public.parent_links l join public.students s on s.id = l.student_id join public.profiles pr on pr.id = l.user_id where s.status = 'studying' and pr.role = 'parent' limit 1;
  select count(distinct l.user_id) into m from public.parent_links l join public.students s on s.id = l.student_id join public.profiles pr on pr.id = l.user_id where s.status = 'studying' and pr.role = 'parent' and s.grade = g;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_in, 'role', 'authenticated')::text, true);
  begin perform public.push_subscribe('https://fcm.googleapis.com/fcm/send/abcdefghijklmnop', repeat('A', 87), repeat('B', 22), 'test', 'academic'); ok := true; exception when others then ok := false; end;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' student saves a THK-Academic device' || chr(10);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform public.acad_news_save(jsonb_build_object('id', nid, 'title', 'ทดสอบ', 'aud_staff', false, 'aud_grades', jsonb_build_array(g), 'notify', true));
  perform set_config('role', 'postgres', true);
  select count(*) into n from public.acad_notices where tag = 'news' and url = '#/news?id=' || nid;
  r := r || case when n = m and n > 0 then 'PASS' else 'FAIL' end || ' students of that grade notified (' || n || ' of ' || m || ')' || chr(10);
  select count(*) into n from public.acad_notices x join public.profiles pr on pr.id = x.user_id where x.url = '#/news?id=' || nid and pr.role <> 'parent';
  r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' no staff notified for students-only' || chr(10);
  select count(*) into n from public.notices where url = '#/news?id=' || nid;
  r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' nothing in Student Life bell' || chr(10);
  select count(*) into n from private.push_queue where url = '#/news?id=' || nid and app <> 'academic';
  r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' pushes only to THK-Academic devices' || chr(10);
  raise exception 'ROLLED BACK%', chr(10) || r;
end $$;
