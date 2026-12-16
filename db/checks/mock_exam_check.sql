-- ศูนย์สอบจำลอง check (security section 108, rewritten 16 Dec 2026 after the AI team review): run in the SQL Editor;
-- ends with an error on purpose that lists PASS / FAIL and rolls back. Refusals count as PASS only with the expected message.
do $$
declare r text := ''; a uuid; t uuid; par uuid; sid text; par2 uuid; sid2 text; ex uuid;
  rd uuid; rd5 uuid; reg uuid; n int; d date := (now() at time zone 'Asia/Bangkok')::date;
begin
  select id into a from public.profiles where (app_access->>'acad_admin')::boolean and role not in ('pending','parent','security','executive') limit 1;
  select p.id into t from public.profiles p where p.role = 'teacher' and coalesce((p.app_access->>'acad_admin')::boolean, false) = false
    and not exists (select 1 from public.mx_staff m where m.user_id = p.id) limit 1;
  select id into ex from public.profiles where role = 'executive' and coalesce((app_access->>'acad_admin')::boolean, false) = false
    and not exists (select 1 from public.mx_staff m where m.user_id = profiles.id) limit 1;
  select pl.user_id, s.id into par, sid from public.parent_links pl join public.students s on s.id = pl.student_id and s.status = 'studying' and s.grade between 4 and 6
    join public.profiles p on p.id = pl.user_id and p.role = 'parent' limit 1;
  select pl.user_id, s.id into par2, sid2 from public.parent_links pl join public.students s on s.id = pl.student_id and s.status = 'studying' and s.grade between 1 and 3
    join public.profiles p on p.id = pl.user_id and p.role = 'parent' where pl.user_id <> par limit 1;
  perform set_config('role', 'authenticated', true);

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  rd := (public.mx_round_save(jsonb_build_object('subject', 'TPAT1', 'title', 'ทดสอบ', 'exam_date', d + 2, 'seats', 1, 'grades', '[4,5,6]'::jsonb, 'full_score', 50))->>'id')::uuid;
  rd5 := (public.mx_round_save(jsonb_build_object('subject', 'TGAT', 'title', 'ทดสอบ', 'exam_date', d + 5, 'seats', 40, 'grades', '[4,5,6]'::jsonb))->>'id')::uuid;
  r := r || case when rd is not null and rd5 is not null then 'PASS' else 'FAIL' end || ' admin makes rounds' || E'\n';

  perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated')::text, true);
  begin perform public.mx_round_save(jsonb_build_object('subject', 'X', 'title', 'X', 'exam_date', d + 3)); r := r || 'FAIL teacher made a round' || E'\n';
  exception when others then r := r || case when sqlerrm like '%เฉพาะผู้ดูแลศูนย์สอบ%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' teacher cannot make rounds' || E'\n'; end;
  select count(*) into n from public.mx_regs; r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' teacher reads 0 registrations' || E'\n';
  begin perform public.mx_register(rd, sid); r := r || 'FAIL teacher registered' || E'\n';
  exception when others then r := r || case when sqlerrm like '%เฉพาะนักเรียน%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' teacher cannot register' || E'\n'; end;

  -- student
  perform set_config('request.jwt.claims', json_build_object('sub', par, 'role', 'authenticated')::text, true);
  r := r || case when public.mx_student_view()->'kids'->0->'rounds' @> jsonb_build_array(jsonb_build_object('id', rd)) then 'PASS' else 'FAIL' end || ' student sees the open round' || E'\n';
  reg := (public.mx_register(rd, sid)->>'id')::uuid;
  r := r || case when reg is not null then 'PASS' else 'FAIL' end || ' student registers' || E'\n';
  begin perform public.mx_register(rd, sid); r := r || 'FAIL registered twice' || E'\n';
  exception when others then r := r || case when sqlerrm like '%สมัครรอบนี้แล้ว%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' one seat per student' || E'\n'; end;
  perform public.mx_reg_action(reg, 'confirm');
  r := r || case when public.mx_student_view()::text like '%"status": "confirmed"%' then 'PASS' else 'FAIL' end || ' confirm 2 days before' || E'\n';
  begin perform public.mx_register(rd, '00000'); r := r || 'FAIL registered someone else' || E'\n';
  exception when others then r := r || case when sqlerrm like '%เฉพาะนักเรียน%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' not someone else' || E'\n'; end;
  begin
    perform public.mx_reg_action((public.mx_register(rd5, sid)->>'id')::uuid, 'confirm'); r := r || 'FAIL confirmed 5 days before' || E'\n';
  exception when others then r := r || case when sqlerrm like '%2 วันก่อนสอบ%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' no confirm 5 days before' || E'\n'; end;
  select count(*) into n from public.mx_rounds; r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' student reads 0 table rows' || E'\n';
  begin insert into public.mx_regs (round_id, student_id) values (rd5, sid); r := r || 'FAIL direct insert' || E'\n';
  exception when insufficient_privilege then r := r || 'PASS no direct insert' || E'\n'; end;

  if par2 is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', par2, 'role', 'authenticated')::text, true);
    begin perform public.mx_register(rd5, sid2); r := r || 'FAIL lower grade registered' || E'\n';
    exception when others then r := r || case when sqlerrm like '%ระดับชั้น%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' grade not open refused' || E'\n'; end;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform public.mx_round_save(jsonb_build_object('id', rd, 'subject', 'TPAT1', 'title', 'ทดสอบ', 'exam_date', d + 2, 'seats', 1, 'grades', '[1,2,3,4,5,6]'::jsonb, 'full_score', 50));
  if par2 is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', par2, 'role', 'authenticated')::text, true);
    begin perform public.mx_register(rd, sid2); r := r || 'FAIL seat over limit' || E'\n';
    exception when others then r := r || case when sqlerrm like '%ที่นั่งเต็ม%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' full round refused' || E'\n'; end;
  end if;

  -- results
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  begin perform public.mx_results_save(rd, '[]'::jsonb, true); r := r || 'FAIL published before the exam day' || E'\n';
  exception when others then r := r || case when sqlerrm like '%ตั้งแต่วันสอบ%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' no publish before the exam day' || E'\n'; end;
  begin perform public.mx_results_save(rd, jsonb_build_array(jsonb_build_object('id', reg, 'attended', true, 'score', 60)), false); r := r || 'FAIL score over full' || E'\n';
  exception when others then r := r || case when sqlerrm like '%ระหว่าง 0 ถึง%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' score over full refused' || E'\n'; end;
  perform public.mx_results_save(rd, jsonb_build_array(jsonb_build_object('id', reg, 'attended', true, 'score', 42)), false);
  select count(*) into n from public.mx_regs where id = reg and score = 42; r := r || case when n = 1 then 'PASS' else 'FAIL' end || ' manager saves 42 (not published)' || E'\n';
  begin perform public.mx_round_save(jsonb_build_object('id', rd, 'subject', 'TPAT1', 'title', 'ทดสอบ', 'exam_date', d + 2, 'seats', 1, 'grades', '[4,5,6]'::jsonb)); r := r || 'FAIL full score cleared' || E'\n';
  exception when others then r := r || case when sqlerrm like '%คะแนนเต็มต้องไม่ว่าง%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' full score cannot be cleared' || E'\n'; end;
  begin perform public.mx_results_save(rd5, jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'score', 1)), false); r := r || 'FAIL score without full' || E'\n';
  exception when others then r := r || case when sqlerrm like '%ตั้งคะแนนเต็ม%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' no score without full score' || E'\n'; end;
  begin perform public.mx_round_delete(rd); r := r || 'FAIL deleted a round with students' || E'\n';
  exception when others then r := r || case when sqlerrm like '%ลบไม่ได้%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' round with students not deleted' || E'\n'; end;

  perform set_config('request.jwt.claims', json_build_object('sub', par, 'role', 'authenticated')::text, true);
  r := r || case when public.mx_student_view()::text not like '%"score": 42%' then 'PASS' else 'FAIL' end || ' student does not see the saved 42 before publish' || E'\n';

  -- exam day arrives (test only: the table owner moves the date), then publish, un-publish, publish again
  perform set_config('role', 'postgres', true);
  update public.mx_rounds set exam_date = d where id = rd;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform public.mx_results_save(rd, jsonb_build_array(jsonb_build_object('id', reg, 'attended', true, 'score', 42)), true);
  perform public.mx_results_save(rd, jsonb_build_array(jsonb_build_object('id', reg, 'attended', true, 'score', 42)), false);
  perform public.mx_results_save(rd, jsonb_build_array(jsonb_build_object('id', reg, 'attended', true, 'score', 42)), true);
  perform set_config('request.jwt.claims', json_build_object('sub', par, 'role', 'authenticated')::text, true);
  r := r || case when public.mx_student_view()::text like '%"score": 42%' then 'PASS' else 'FAIL' end || ' student sees 42 after publish' || E'\n';
  begin perform public.mx_round_delete(rd); r := r || 'FAIL student deleted' || E'\n';
  exception when others then r := r || case when sqlerrm like '%เฉพาะผู้ดูแลศูนย์สอบ%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' student cannot delete' || E'\n'; end;

  -- executive: refused until ticked, then writes (owner's choice ก)
  if ex is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', ex, 'role', 'authenticated')::text, true);
    begin perform public.mx_round_save(jsonb_build_object('subject', 'E', 'title', 'E', 'exam_date', d + 4)); r := r || 'FAIL executive wrote before tick' || E'\n';
    exception when others then r := r || case when sqlerrm like '%เฉพาะผู้ดูแลศูนย์สอบ%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' executive refused before tick' || E'\n'; end;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    perform public.mx_staff_set(ex, true);   -- the admin ticks the executive
    perform set_config('request.jwt.claims', json_build_object('sub', ex, 'role', 'authenticated')::text, true);
    begin perform public.mx_round_save(jsonb_build_object('subject', 'E', 'title', 'E', 'exam_date', d + 4)); r := r || 'PASS ticked executive saves a round' || E'\n';
    exception when others then r := r || 'FAIL ticked executive (' || sqlerrm || ')' || E'\n'; end;
  else r := r || 'SKIP no executive account' || E'\n'; end if;

  perform set_config('role', 'postgres', true);
  select count(*) into n from public.acad_notices where tag = 'mx' and user_id = par; r := r || case when n = 1 then 'PASS' else 'FAIL' end || ' result notice once (' || n || ')' || E'\n';
  select count(*) into n from public.acad_history where menu = 'mx'; r := r || case when n >= 3 then 'PASS' else 'FAIL' end || ' history ' || n || E'\n';
  r := r || case when not has_function_privilege('anon', 'public.mx_register(uuid,text)', 'execute') and not has_function_privilege('anon', 'public.mx_student_view()', 'execute')
    and not has_function_privilege('anon', 'public.mx_round_save(jsonb)', 'execute') then 'PASS' else 'FAIL' end || ' no anon' || E'\n';
  r := r || case when (select bool_and(prosecdef and 'search_path=""' = any(proconfig)) from pg_proc
     where pronamespace = 'public'::regnamespace and proname like 'mx\_%') then 'PASS' else 'FAIL' end || ' definer + search_path' || E'\n';
  raise exception 'ROLLED BACK%', E'\n' || r;
end $$;

-- second review (16 Dec 2026, .ai/1797387065385): run separately
do $$
declare r text := ''; a uuid; par uuid; sid text; rd uuid; rf uuid; reg uuid; n int; d date := (now() at time zone 'Asia/Bangkok')::date;
begin
  select id into a from public.profiles where (app_access->>'acad_admin')::boolean and role not in ('pending','parent','security','executive') limit 1;
  select pl.user_id, s.id into par, sid from public.parent_links pl join public.students s on s.id = pl.student_id and s.status = 'studying' and s.grade between 4 and 6
    join public.profiles p on p.id = pl.user_id and p.role = 'parent' limit 1;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  rd := (public.mx_round_save(jsonb_build_object('subject', 'T1', 'title', 'T', 'exam_date', d + 3, 'seats', 5, 'grades', '[4,5,6]'::jsonb, 'full_score', 50))->>'id')::uuid;
  rf := (public.mx_round_save(jsonb_build_object('subject', 'T2', 'title', 'T', 'exam_date', d + 3, 'seats', 5, 'grades', '[4,5,6]'::jsonb))->>'id')::uuid;
  -- student: cancel and register again (allowed up to 3 cancels)
  perform set_config('request.jwt.claims', json_build_object('sub', par, 'role', 'authenticated')::text, true);
  for n in 1..3 loop reg := (public.mx_register(rd, sid)->>'id')::uuid; perform public.mx_reg_action(reg, 'cancel'); end loop;
  begin perform public.mx_register(rd, sid); r := r || 'FAIL 4th register after 3 cancels' || E'\n';
  exception when others then r := r || case when sqlerrm like '%ไม่เกิน 3 ครั้ง%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' register again limited to 3 cancels' || E'\n'; end;
  reg := (public.mx_register(rf, sid)->>'id')::uuid;
  r := r || case when reg is not null then 'PASS' else 'FAIL' end || ' registers in another round' || E'\n';
  -- exam day: confirm / cancel refused
  perform set_config('role', 'postgres', true); update public.mx_rounds set exam_date = d where id = rf; perform set_config('role', 'authenticated', true);
  begin perform public.mx_reg_action(reg, 'confirm'); r := r || 'FAIL confirm on the exam day' || E'\n';
  exception when others then r := r || case when sqlerrm like '%เลยกำหนด%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' no confirm on the exam day' || E'\n'; end;
  begin perform public.mx_reg_action(reg, 'cancel'); r := r || 'FAIL cancel on the exam day' || E'\n';
  exception when others then r := r || case when sqlerrm like '%เลยกำหนด%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' no cancel on the exam day' || E'\n'; end;
  -- manager
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  begin perform public.mx_results_save(rf, '[]'::jsonb, true); r := r || 'FAIL published without full score' || E'\n';
  exception when others then r := r || case when sqlerrm like '%ก่อนประกาศผล%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' no publish without full score' || E'\n'; end;
  perform public.mx_round_save(jsonb_build_object('id', rf, 'subject', 'T2', 'title', 'T', 'exam_date', d, 'seats', 5, 'grades', '[4,5,6]'::jsonb, 'full_score', 50));
  begin perform public.mx_results_save(rf, jsonb_build_array(jsonb_build_object('id', reg, 'attended', null, 'score', 10)), false); r := r || 'FAIL score without มา' || E'\n';
  exception when others then r := r || case when sqlerrm like '%เฉพาะนักเรียนที่บันทึกว่ามาสอบ%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' score only for มา' || E'\n'; end;
  begin perform public.mx_round_save(jsonb_build_object('id', rf, 'subject', 'T2', 'title', 'T', 'exam_date', d, 'seats', 5, 'full_score', 50,
      'grades', to_jsonb(array_remove(array[4,5,6], (select grade from public.mx_regs where id = reg)))));   -- the student's own grade taken out
    r := r || 'FAIL grade with students removed' || E'\n';
  exception when others then r := r || case when sqlerrm like '%เอาระดับนั้นออกไม่ได้%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' grade with students kept' || E'\n'; end;
  -- publish with the student not yet marked, then mark มา: one notice at that save
  perform public.mx_results_save(rf, '[]'::jsonb, true);
  perform set_config('role', 'postgres', true); select count(*) into n from public.acad_notices where tag = 'mx' and user_id = par; perform set_config('role', 'authenticated', true); r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' no notice while not marked (' || n || ')' || E'\n';
  perform public.mx_results_save(rf, jsonb_build_array(jsonb_build_object('id', reg, 'attended', true, 'score', 30, 'was_att', null, 'was_score', '')), true);
  perform set_config('role', 'postgres', true); select count(*) into n from public.acad_notices where tag = 'mx' and user_id = par; perform set_config('role', 'authenticated', true); r := r || case when n = 1 then 'PASS' else 'FAIL' end || ' marked มา later gets the notice (' || n || ')' || E'\n';
  perform public.mx_results_save(rf, jsonb_build_array(jsonb_build_object('id', reg, 'attended', true, 'score', 31)), true);
  perform set_config('role', 'postgres', true); select count(*) into n from public.acad_notices where tag = 'mx' and user_id = par; perform set_config('role', 'authenticated', true); r := r || case when n = 1 then 'PASS' else 'FAIL' end || ' still one notice after another save (' || n || ')' || E'\n';
  -- another manager's page still shows 30: refused
  begin perform public.mx_results_save(rf, jsonb_build_array(jsonb_build_object('id', reg, 'attended', true, 'score', 40, 'was_att', true, 'was_score', '30')), true); r := r || 'FAIL overwrote a newer save' || E'\n';
  exception when others then r := r || case when sqlstate = '40001' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' stale page refused' || E'\n'; end;
  begin perform public.mx_round_save(jsonb_build_object('id', rf, 'subject', 'T2', 'title', 'T', 'exam_date', d + 7, 'seats', 5, 'grades', '[4,5,6]'::jsonb, 'full_score', 50)); r := r || 'FAIL published round moved ahead' || E'\n';
  exception when others then r := r || case when sqlerrm like '%ย้ายวันสอบ%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' published round not moved ahead' || E'\n'; end;
  begin perform public.mx_results_save(rf, jsonb_build_array(jsonb_build_object('id', reg, 'attended', 'maybe')), false); r := r || 'FAIL bad attended accepted' || E'\n';
  exception when others then r := r || case when sqlerrm like '%ค่ามาสอบ%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' bad attended message' || E'\n'; end;
  raise exception 'ROLLED BACK%', E'\n' || r;
end $$;
