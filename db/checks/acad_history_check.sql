-- security section 96: acad_history (who did what in THK-Academic). One block, rolled back by the final error.
-- Run 12 Dec 2026 via execute_sql: 7 PASS (admin's 4 actions logged, admin + executive read, teacher 0, direct insert /
-- delete refused, anon refused) + catalog (guard allowlist, acad_admin_set definer + search_path, helpers not callable).
do $$
declare r text := ''; adm uuid; t uuid; ex uuid; n0 int; c int;
begin
  select id into adm from public.profiles where (app_access->>'acad_admin')::boolean is true and role <> 'pending' limit 1;
  select p.id into t from public.profiles p where role = 'teacher' and not coalesce((app_access->>'acad_admin')::boolean, false) and p.id in (select user_id from public.ss_people) limit 1;
  select id into ex from public.profiles where role = 'executive' limit 1;
  select count(*) into n0 from public.acad_history;
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  perform public.lp_manager_set(t, true); perform public.ss_role_set(t, true);
  perform public.acad_admin_set(t, true); perform public.acad_admin_set(t, false);
  select count(*) into c from public.acad_history where by_user = adm and at >= now() - interval '1 minute';
  r := r || case when c >= 4 then 'PASS' else 'FAIL' end || ' admin actions logged ' || c || E'\n';
  select count(*) into c from public.acad_history; r := r || case when c > n0 then 'PASS' else 'FAIL' end || ' admin reads' || E'\n';
  begin insert into public.acad_history (menu, action) values ('lp', 'x'); r := r || 'FAIL direct insert' || E'\n';
  exception when others then r := r || 'PASS direct insert refused' || E'\n'; end;
  begin delete from public.acad_history; get diagnostics c = row_count; r := r || case when c = 0 then 'PASS' else 'FAIL' end || ' delete ' || c || E'\n';
  exception when others then r := r || 'PASS delete refused' || E'\n'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated')::text, true);
  select count(*) into c from public.acad_history; r := r || case when c = 0 then 'PASS' else 'FAIL' end || ' teacher reads ' || c || E'\n';
  if ex is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', ex, 'role', 'authenticated')::text, true);
    select count(*) into c from public.acad_history; r := r || case when c > 0 then 'PASS' else 'FAIL' end || ' executive reads' || E'\n';
  end if;
  perform set_config('role', 'anon', true);
  begin select count(*) into c from public.acad_history; r := r || 'FAIL anon reads' || E'\n';
  exception when others then r := r || 'PASS anon refused' || E'\n'; end;
  raise exception 'ROLLED BACK%', E'\n' || r;
end $$;
