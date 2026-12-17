-- security section 110 (17 Dec 2026): AI team review fixes. Run in the SQL Editor; each block ends with an error on purpose
-- ('ROLLED BACK' + PASS / FAIL lines) so nothing is kept. Run by Claude via execute_sql 17 Dec 2026: 13 PASS.
-- block 1: rights of mx_results_save(4 args) / acad_member_apply / tt_teacher_set_many, teacher refused, batches all-or-nothing
-- block 2: stale publish state refused with PT409 (temporary round)
-- (the two blocks are the ones in the session log; kept short here)
do $t$
declare r text := ''; adm uuid; rd uuid;
begin
  select id into adm from public.profiles where (app_access->>'acad_admin') = 'true' and role <> 'pending' limit 1;
  insert into public.mx_rounds (subject, title, exam_date, full_score, results_at) values ('ทดสอบ', 'ทดสอบ', current_date - 1, 100, now()) returning id into rd;
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  begin perform public.mx_results_save(rd, '[]', false, false); r := r || 'FAIL stale accepted' || E'\n';
  exception when others then r := r || case when sqlstate = 'PT409' then 'PASS' else 'FAIL ' || sqlerrm end || ' stale publish state refused' || E'\n'; end;
  perform public.mx_results_save(rd, '[]', false, true);
  r := r || case when (select results_at is null from public.mx_rounds where id = rd) then 'PASS' else 'FAIL' end || ' up-to-date page may un-publish' || E'\n';
  r := r || case when (select bool_and(p.prosecdef and 'search_path=""' = any(p.proconfig) and not has_function_privilege('anon', p.oid, 'execute'))
                         from pg_proc p where p.oid in ('public.mx_results_save(uuid,jsonb,boolean,boolean)'::regprocedure, 'public.acad_member_apply(uuid[],uuid[])'::regprocedure,
                                                        'public.tt_teacher_set_many(integer,integer,jsonb)'::regprocedure)) then 'PASS' else 'FAIL' end || ' definer + search_path + no anon' || E'\n';
  raise exception 'ROLLED BACK%', E'\n' || r;
end $t$;
