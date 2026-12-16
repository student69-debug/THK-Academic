-- super admin check (security section 109): run in the SQL Editor; ends with an error on purpose that lists PASS / FAIL and rolls back.
-- 16 Dec 2026: 10 PASS (one super, list locked for another admin, other admin refused through acad_admin_set, Student Life admin direct
-- profiles edit refused, nobody else can set acad_super, super sees own row unlocked and removes another admin, super = acad_admin, no anon).
do $$
declare r text := ''; su uuid; a uuid; sl uuid; n int; lk boolean;
begin
  select id into su from public.profiles where (app_access->>'acad_super') = 'true' limit 1;
  select id into a from public.profiles where (app_access->>'acad_admin')::boolean and coalesce((app_access->>'acad_super'),'') <> 'true' and role not in ('executive') limit 1;
  select id into sl from public.profiles where role = 'admin' and coalesce((app_access->>'acad_admin'),'') <> 'true' limit 1;
  select count(*) into n from public.profiles where (app_access->>'acad_super') = 'true';
  r := r || case when n = 1 and su is not null then 'PASS' else 'FAIL' end || ' one super admin (' || n || ')' || E'\n';
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  select locked into lk from public.acad_admin_list() where id = su;
  r := r || case when lk then 'PASS' else 'FAIL' end || ' list shows the super row locked for another admin' || E'\n';
  begin perform public.acad_admin_set(su, false); r := r || 'FAIL admin removed super' || E'\n';
  exception when others then r := r || case when sqlerrm like '%ออกไม่ได้%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' other admin cannot remove super (menu)' || E'\n'; end;
  begin perform public.acad_admin_set(su, true); r := r || 'PASS granting again is harmless' || E'\n'; exception when others then r := r || 'FAIL grant (' || sqlerrm || ')' || E'\n'; end;
  if sl is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', sl, 'role', 'authenticated')::text, true);
    begin update public.profiles set app_access = app_access - 'acad_admin' where id = su;
      r := r || case when (select (app_access->>'acad_admin') from public.profiles where id = su) = 'true' then 'PASS' else 'FAIL' end || ' Student Life admin direct edit did not remove it' || E'\n';
    exception when others then r := r || 'PASS Student Life admin direct edit refused' || E'\n'; end;
    begin update public.profiles set app_access = coalesce(app_access,'{}') || '{"acad_super": true}' where id = sl;
      r := r || case when (select (app_access->>'acad_super') from public.profiles where id = sl) is null then 'PASS' else 'FAIL' end || ' nobody else can make a super admin' || E'\n';
    exception when others then r := r || 'PASS nobody else can make a super admin' || E'\n'; end;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true);
  select locked into lk from public.acad_admin_list() where id = su;
  r := r || case when not lk then 'PASS' else 'FAIL' end || ' super sees own row unlocked' || E'\n';
  begin perform public.acad_admin_set(a, false); r := r || 'PASS super removes another admin' || E'\n'; exception when others then r := r || 'FAIL super remove (' || sqlerrm || ')' || E'\n'; end;
  r := r || case when private.acad_admin() then 'PASS' else 'FAIL' end || ' super is a TK-Academic admin' || E'\n';
  perform set_config('role', 'postgres', true);
  r := r || case when not has_function_privilege('anon', 'public.acad_admin_list()', 'execute') and not has_function_privilege('authenticated', 'private.acad_super()', 'execute') then 'PASS' else 'FAIL' end || ' no anon / helper not callable' || E'\n';
  raise exception 'ROLLED BACK%', E'\n' || r;
end $$;
