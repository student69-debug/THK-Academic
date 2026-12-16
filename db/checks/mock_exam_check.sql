-- ศูนย์สอบจำลอง check (security section 108): run in the SQL Editor; ends with an error on purpose that lists PASS / FAIL and rolls back.
do $$
declare r text := ''; a uuid; t uuid; par uuid; sid text; par2 uuid; sid2 text; ex uuid;
  rd uuid; rd5 uuid; reg uuid; n int; j jsonb; d date := (now() at time zone 'Asia/Bangkok')::date;
begin
  select id into a from public.profiles where (app_access->>'acad_admin')::boolean and role not in ('pending','parent','security') limit 1;
  select p.id into t from public.profiles p where p.role = 'teacher' and coalesce((p.app_access->>'acad_admin')::boolean, false) = false
    and not exists (select 1 from public.mx_staff m where m.user_id = p.id) limit 1;
  select pl.user_id, s.id into par, sid from public.parent_links pl join public.students s on s.id = pl.student_id and s.status = 'studying' and s.grade between 4 and 6
    join public.profiles p on p.id = pl.user_id and p.role = 'parent' limit 1;
  select pl.user_id, s.id into par2, sid2 from public.parent_links pl join public.students s on s.id = pl.student_id and s.status = 'studying' and s.grade between 1 and 3
    join public.profiles p on p.id = pl.user_id and p.role = 'parent' where pl.user_id <> par limit 1;
  perform set_config('role', 'authenticated', true);

  -- manager makes two rounds (2 days ahead: confirm allowed; 5 days ahead: not yet), seats 1 on the first
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  rd := (public.mx_round_save(jsonb_build_object('subject', 'TPAT1', 'title', 'ทดสอบ', 'exam_date', d + 2, 'seats', 1, 'grades', '[4,5,6]'::jsonb, 'full_score', 50))->>'id')::uuid;
  rd5 := (public.mx_round_save(jsonb_build_object('subject', 'TGAT', 'title', 'ทดสอบ', 'exam_date', d + 5, 'seats', 40, 'grades', '[4,5,6]'::jsonb))->>'id')::uuid;
  r := r || case when rd is not null and rd5 is not null then 'PASS' else 'FAIL' end || ' admin makes rounds' || E'\n';

  perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated')::text, true);
  begin perform public.mx_round_save(jsonb_build_object('subject', 'X', 'title', 'X', 'exam_date', d + 3)); r := r || 'FAIL teacher made a round' || E'\n';
  exception when others then r := r || 'PASS teacher cannot make rounds' || E'\n'; end;
  select count(*) into n from public.mx_regs; r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' teacher reads 0 registrations' || E'\n';
  begin perform public.mx_register(rd, sid); r := r || 'FAIL teacher registered' || E'\n'; exception when others then r := r || 'PASS teacher cannot register' || E'\n'; end;

  -- student
  perform set_config('request.jwt.claims', json_build_object('sub', par, 'role', 'authenticated')::text, true);
  j := public.mx_student_view();
  r := r || case when j->'kids'->0->'rounds' @> jsonb_build_array(jsonb_build_object('id', rd)) then 'PASS' else 'FAIL' end || ' student sees the open round' || E'\n';
  reg := (public.mx_register(rd, sid)->>'id')::uuid;
  r := r || case when reg is not null then 'PASS' else 'FAIL' end || ' student registers' || E'\n';
  begin perform public.mx_register(rd, sid); r := r || 'FAIL registered twice' || E'\n'; exception when others then r := r || 'PASS one seat per student' || E'\n'; end;
  perform public.mx_reg_action(reg, 'confirm');
  r := r || case when public.mx_student_view()::text like '%"status": "confirmed"%' then 'PASS' else 'FAIL' end || ' confirm 2 days before' || E'\n';
  begin perform public.mx_register(rd, '00000'); r := r || 'FAIL registered someone else' || E'\n'; exception when others then r := r || 'PASS not someone else' || E'\n'; end;
  begin
    perform public.mx_reg_action((public.mx_register(rd5, sid)->>'id')::uuid, 'confirm'); r := r || 'FAIL confirmed 5 days before' || E'\n';
  exception when others then r := r || 'PASS no confirm 5 days before' || E'\n'; end;
  select count(*) into n from public.mx_rounds; r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' student reads 0 table rows' || E'\n';
  begin insert into public.mx_regs (round_id, student_id) values (rd5, sid); r := r || 'FAIL direct insert' || E'\n';
  exception when others then r := r || 'PASS no direct insert' || E'\n'; end;

  -- second student: seat full (seats 1), wrong grade
  if par2 is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', par2, 'role', 'authenticated')::text, true);
    begin perform public.mx_register(rd5, sid2); r := r || 'FAIL lower grade registered' || E'\n'; exception when others then r := r || 'PASS grade not open refused' || E'\n'; end;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform public.mx_round_save(jsonb_build_object('id', rd, 'subject', 'TPAT1', 'title', 'ทดสอบ', 'exam_date', d + 2, 'seats', 1, 'grades', '[1,2,3,4,5,6]'::jsonb, 'full_score', 50));
  if par2 is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', par2, 'role', 'authenticated')::text, true);
    begin perform public.mx_register(rd, sid2); r := r || 'FAIL seat over limit' || E'\n'; exception when others then r := r || 'PASS full round refused' || E'\n'; end;
  end if;

  -- results: score above full refused, then publish; student sees the score
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  begin perform public.mx_results_save(rd, jsonb_build_array(jsonb_build_object('id', reg, 'attended', true, 'score', 60)), false); r := r || 'FAIL score over full' || E'\n';
  exception when others then r := r || 'PASS score over full refused' || E'\n'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', par, 'role', 'authenticated')::text, true);
  j := public.mx_student_view();
  r := r || case when not (j::text like '%"score": 42%') then 'PASS' else 'FAIL' end || ' no score before publish' || E'\n';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform public.mx_results_save(rd, jsonb_build_array(jsonb_build_object('id', reg, 'attended', true, 'score', 42)), true);
  perform set_config('request.jwt.claims', json_build_object('sub', par, 'role', 'authenticated')::text, true);
  j := public.mx_student_view();
  r := r || case when j::text like '%"score": 42%' then 'PASS' else 'FAIL' end || ' score after publish' || E'\n';
  begin perform public.mx_round_delete(rd); r := r || 'FAIL student deleted' || E'\n'; exception when others then r := r || 'PASS student cannot delete' || E'\n'; end;

  perform set_config('role', 'postgres', true);
  select count(*) into n from public.acad_notices where tag = 'mx' and user_id = par; r := r || case when n >= 1 then 'PASS' else 'FAIL' end || ' result notice' || E'\n';
  select count(*) into n from public.acad_history where menu = 'mx'; r := r || case when n >= 3 then 'PASS' else 'FAIL' end || ' history ' || n || E'\n';
  r := r || case when not has_function_privilege('anon', 'public.mx_register(uuid,text)', 'execute') and not has_function_privilege('anon', 'public.mx_student_view()', 'execute')
    and not has_function_privilege('anon', 'public.mx_round_save(jsonb)', 'execute') then 'PASS' else 'FAIL' end || ' no anon' || E'\n';
  r := r || case when (select bool_and(prosecdef and 'search_path=""' = any(proconfig)) from pg_proc
     where pronamespace = 'public'::regnamespace and proname like 'mx\_%') then 'PASS' else 'FAIL' end || ' definer + search_path' || E'\n';
  raise exception 'ROLLED BACK%', E'\n' || r;
end $$;
