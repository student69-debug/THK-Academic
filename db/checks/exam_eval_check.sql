-- security section 113: ประเมินการจัดสอบ (ev_*). Real accounts, one do-block, ends with an error that lists the results and rolls everything back.
-- 24 Dec 2026 first run (longer version): closed form refused, 7 bad answers refused, edit keeps one answer, teacher cannot open / read results / read who, executive answers + reads but cannot save settings,
-- questions locked after an answer, parent sees nothing, 247 notices in TK-Academic only, second notice within 12 h refused.
do $$
declare r text := ''; f uuid; a uuid; t uuid[]; ans jsonb; i int; form jsonb;
begin
  select id, e.form into f, form from public.ev_forms e order by created_at limit 1;
  select id into a from public.profiles where coalesce((app_access->>'acad_admin')::boolean, false) and staff_status = 'active' and role <> 'executive' limit 1;
  t := array(select p.id from public.profiles p where role = 'teacher' and staff_status = 'active' and not coalesce((app_access->>'acad_admin')::boolean, false)
    and not exists (select 1 from public.acad_menu_admins m where m.user_id = p.id) limit 3);
  delete from public.ev_answers; delete from public.ev_links; update public.ev_forms set open = true, due = null where id = f;
  ans := jsonb_build_object('statuses', jsonb_build_array(form->'statuses'->0), 'dept', form->'depts'->0, 'scores', (select jsonb_agg(4) from generate_series(1, private.ev_items(form))),
    'problems', jsonb_build_array(form->'none'), 'texts', (select jsonb_agg('x'::text) from jsonb_array_elements(form->'texts')));
  for i in 1..3 loop
    perform set_config('request.jwt.claims', json_build_object('sub', t[i], 'role', 'authenticated')::text, true); set local role authenticated;
    perform public.ev_answer_save(f, ans); perform public.ev_answer_save(f, ans);
    begin perform public.ev_summary(f); r := r || 'teacher summary FAIL; '; exception when others then null; end;
    begin perform 1 from public.ev_answers; r := r || 'answers readable FAIL; '; exception when others then null; end;
    begin perform 1 from public.ev_links; r := r || 'links readable FAIL; '; exception when others then null; end;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    if (public.ev_summary(f)->>'hidden')::boolean <> (i < 3) then r := r || 'hidden rule FAIL at ' || i || '; '; end if;
    if public.ev_who(f)::text ~ 'score|answer' then r := r || 'who leaks FAIL; '; end if;
    begin perform 1 from public.ev_answers; r := r || 'admin reads answers FAIL; '; exception when others then null; end;
    reset role;
  end loop;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.proname like 'ev\_%' and (has_function_privilege('anon', p.oid, 'execute') or (n.nspname = 'private' and has_function_privilege('authenticated', p.oid, 'execute')))) then r := r || 'function rights FAIL; '; end if;
  raise exception 'ROLLED BACK %', case when r = '' then 'all PASS' else r end;
end $$;
