-- TK Online Classroom check (security section 99): run in the SQL Editor; ends with an error on purpose that lists PASS / FAIL and rolls back.
do $$
declare r text := ''; t uuid; g int; rm int; o uuid; a uuid; par uuid; n int; j jsonb;
begin
  select tr.user_id, tr.grade, tr.room into t, g, rm from public.teacher_rooms tr join public.profiles p on p.id = tr.user_id
   where p.role = 'teacher' and coalesce((p.app_access->>'acad_admin')::boolean, false) = false limit 1;
  select p.id into o from public.profiles p where p.role = 'teacher' and coalesce((p.app_access->>'acad_admin')::boolean,false)=false
   and not exists (select 1 from public.teacher_rooms x where x.user_id = p.id and x.grade = g and x.room = rm) limit 1;
  select id into a from public.profiles where (app_access->>'acad_admin')::boolean and role not in ('pending','parent','security') limit 1;
  select id into par from public.profiles where role = 'parent' limit 1;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated')::text, true);
  j := public.ol_list(); r := r || case when jsonb_array_length(j) > 100 then 'PASS' else 'FAIL' end || ' list ' || jsonb_array_length(j) || E'\n';
  perform public.ol_set(g, rm, 'https://line.me/R/ti/g/AbC123xyz');
  select count(*) into n from public.ol_rooms where grade = g and room = rm; r := r || case when n = 1 then 'PASS' else 'FAIL' end || ' homeroom saves' || E'\n';
  begin perform public.ol_set(g, rm, 'javascript:alert(1)'); r := r || 'FAIL bad url accepted' || E'\n'; exception when others then r := r || 'PASS bad url refused' || E'\n'; end;
  begin perform public.ol_set(g, rm, 'https://line.me/x'' onclick=1'); r := r || 'FAIL quote accepted' || E'\n'; exception when others then r := r || 'PASS quote refused' || E'\n'; end;
  begin insert into public.ol_rooms (grade, room, url) values (g, rm, 'https://line.me/zz'); r := r || 'FAIL direct insert' || E'\n'; exception when others then r := r || 'PASS no direct insert' || E'\n'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  begin perform public.ol_set(g, rm, 'https://line.me/R/ti/g/other'); r := r || 'FAIL other teacher' || E'\n'; exception when others then r := r || 'PASS other teacher refused' || E'\n'; end;
  select count(*) into n from public.ol_rooms; r := r || case when n >= 1 then 'PASS' else 'FAIL' end || ' other teacher reads' || E'\n';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform public.ol_set(g, rm, ''); select count(*) into n from public.ol_rooms where grade = g and room = rm;
  r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' admin clears' || E'\n';
  perform set_config('request.jwt.claims', json_build_object('sub', par, 'role', 'authenticated')::text, true);
  begin perform public.ol_list(); r := r || 'FAIL parent list' || E'\n'; exception when others then r := r || 'PASS parent refused' || E'\n'; end;
  perform set_config('role', 'postgres', true);
  select count(*) into n from public.acad_history where menu = 'ol'; r := r || case when n >= 2 then 'PASS' else 'FAIL' end || ' history ' || n || E'\n';
  r := r || case when not has_function_privilege('anon', 'public.ol_list()', 'execute') and not has_function_privilege('anon', 'public.ol_set(int,int,text)', 'execute') then 'PASS' else 'FAIL' end || ' no anon' || E'\n';
  raise exception 'ROLLED BACK%', E'\n' || r;
end $$;

-- student side (ol_my_class): run separately
do $$
declare r text := ''; par uuid; g int; rm int; t uuid; j jsonb; n int;
begin
  select pl.user_id, s.grade, s.room into par, g, rm from public.parent_links pl join public.students s on s.id = pl.student_id and s.status = 'studying'
   join public.profiles p on p.id = pl.user_id and p.role = 'parent' limit 1;
  select id into t from public.profiles where role = 'teacher' limit 1;
  insert into public.ol_rooms (grade, room, url) values (g, rm, 'https://line.me/R/ti/g/Mine1'), (case when g = 1 then 2 else 1 end, 1, 'https://line.me/R/ti/g/Other1');
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', par, 'role', 'authenticated')::text, true);
  j := public.ol_my_class();
  r := r || case when jsonb_array_length(j) >= 1 and j->0->>'url' = 'https://line.me/R/ti/g/Mine1' and not j::text like '%Other1%' then 'PASS' else 'FAIL' end || ' parent sees own class only' || E'\n';
  begin perform public.ol_list(); r := r || 'FAIL parent ol_list' || E'\n'; exception when others then r := r || 'PASS parent ol_list refused' || E'\n'; end;
  select count(*) into n from public.ol_rooms; r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' parent reads 0 table rows' || E'\n';
  perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated')::text, true);
  begin perform public.ol_my_class(); r := r || 'FAIL teacher my_class' || E'\n'; exception when others then r := r || 'PASS teacher refused' || E'\n'; end;
  perform set_config('role', 'postgres', true);
  r := r || case when not has_function_privilege('anon', 'public.ol_my_class()', 'execute') then 'PASS' else 'FAIL' end || ' no anon' || E'\n';
  raise exception 'ROLLED BACK%', E'\n' || r;
end $$;
