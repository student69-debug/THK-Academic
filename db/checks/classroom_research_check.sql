-- security section 112: วิจัยในชั้นเรียน (rs_*). One do-block, real accounts picked by role, ends with an error that lists the results and rolls everything back.
-- 23 Dec 2026 run: 20 checks PASS (admin setup, teacher refused admin action / form upload / own score, send needs a file,
-- other-dept teacher reads 0 + no file + refused, judge reads 1 + file, over-max + missing item refused, total 23.5, avg 26.75,
-- rubric locked after scoring, edit after score refused, result null before publish / 26.75 after, teacher reads 0 scores, 2 notices, 6 history lines, Drive target 1).
do $$
declare r text := ''; t_u uuid; j_u uuid; o_u uuid; a_u uuid; v_dept text; w jsonb; v_id uuid; x jsonb; n int; v_avg text;
begin
  select sp.user_id, sp.dept into t_u, v_dept from public.ss_people sp join public.profiles p on p.id = sp.user_id
   where p.role = 'teacher' and p.staff_status = 'active' and sp.dept = 'คณิตศาสตร์' and not coalesce((p.app_access->>'acad_admin')::boolean, false) limit 1;
  select sp.user_id into j_u from public.ss_people sp join public.profiles p on p.id = sp.user_id
   where p.role = 'teacher' and p.staff_status = 'active' and sp.dept = v_dept and sp.user_id <> t_u and not coalesce((p.app_access->>'acad_admin')::boolean, false) limit 1;
  select sp.user_id into o_u from public.ss_people sp join public.profiles p on p.id = sp.user_id
   where p.role = 'teacher' and p.staff_status = 'active' and sp.dept <> v_dept and not coalesce((p.app_access->>'acad_admin')::boolean, false) limit 1;
  select id into a_u from public.profiles where coalesce((app_access->>'acad_admin')::boolean, false) and staff_status = 'active' limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', a_u, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.rs_term_save('{"term":"2/2569","rubric":[{"id":"a","label":"ชื่อเรื่อง","max":10},{"id":"b","label":"วิธีวิจัย","max":20}]}');
  perform public.rs_judge_set(v_dept, j_u, true); r := r || 'admin setup PASS; ';
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', t_u, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.rs_term_save('{"term":"2/2569","open":false}'); r := r || 'teacher term_save FAIL; '; exception when others then r := r || 'teacher term_save refused PASS; '; end;
  w := public.rs_work_save('{"term":"2/2569","title":"ทดสอบ","name":"ครูทดสอบ","rank":"ชำนาญการ","dept":"คณิตศาสตร์"}'); v_id := (w->>'id')::uuid;
  begin perform public.rs_work_save('{"term":"2/2569","send":true}'); r := r || 'send without file FAIL; '; exception when others then r := r || 'send without file refused PASS; '; end;
  insert into storage.objects (bucket_id, name, owner) values ('research', v_id || '/abc.pdf', t_u);
  begin insert into storage.objects (bucket_id, name, owner) values ('research', 'forms/x.pdf', t_u); r := r || 'teacher form upload FAIL; '; exception when others then r := r || 'teacher form upload refused PASS; '; end;
  w := public.rs_work_save(jsonb_build_object('term', '2/2569', 'file', jsonb_build_object('path', v_id || '/abc.pdf', 'name', 'งาน.pdf', 'size', 100), 'send', true)); r := r || 'sent=' || (w->>'status') || '; ';
  begin perform public.rs_score_save(v_id, '{"a":5,"b":5}', null); r := r || 'own score FAIL; '; exception when others then r := r || 'own score refused PASS; '; end;
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', o_u, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.rs_works where id = v_id; r := r || 'other reads ' || n || '; ';
  begin perform public.rs_score_save(v_id, '{"a":5,"b":5}', null); r := r || 'other score FAIL; '; exception when others then r := r || 'other score refused PASS; '; end;
  select count(*) into n from storage.objects where bucket_id = 'research' and name = v_id || '/abc.pdf'; r := r || 'other file ' || n || '; ';
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', j_u, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.rs_works where id = v_id; r := r || 'judge reads ' || n || '; ';
  begin perform public.rs_score_save(v_id, '{"a":11,"b":5}', null); r := r || 'over max FAIL; '; exception when others then r := r || 'over max refused PASS; '; end;
  begin perform public.rs_score_save(v_id, '{"a":5}', null); r := r || 'missing item FAIL; '; exception when others then r := r || 'missing refused PASS; '; end;
  x := public.rs_score_save(v_id, '{"a":8,"b":15.5}', 'ดี'); r := r || 'judge total ' || (x->>'total') || '; ';
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', a_u, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.rs_score_save(v_id, '{"a":10,"b":20}', null);
  select e->>'avg' into v_avg from jsonb_array_elements(public.rs_overview('2/2569')) e where e->>'id' = v_id::text; r := r || 'avg ' || v_avg || '; ';
  begin perform public.rs_term_save('{"term":"2/2569","rubric":[{"id":"a","label":"x","max":5}]}'); r := r || 'rubric lock FAIL; '; exception when others then r := r || 'rubric locked PASS; '; end;
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', t_u, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.rs_work_save('{"term":"2/2569","title":"แก้"}'); r := r || 'edit after score FAIL; '; exception when others then r := r || 'edit after score refused PASS; '; end;
  r := r || 'before publish ' || coalesce(public.rs_my_result('2/2569')->>'avg', 'hidden') || '; ';
  select count(*) into n from public.rs_scores; r := r || 'teacher reads scores ' || n || '; ';
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', a_u, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.rs_term_save('{"term":"2/2569","published":true}');
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', t_u, 'role', 'authenticated')::text, true); set local role authenticated;
  r := r || 'after publish ' || (public.rs_my_result('2/2569')->>'avg') || '; ';
  reset role;
  select count(*) into n from public.drive_sync_target('research', v_id || '/abc.pdf'); r := r || 'drive target ' || n || '; ';
  raise exception 'ROLLED BACK %', r;
end $$;
