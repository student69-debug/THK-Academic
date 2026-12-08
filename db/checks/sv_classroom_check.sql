-- Run in the Supabase SQL Editor. It ends with an error on purpose: the error rolls everything back and lists every check.
-- 71. THK-Academic นิเทศห้องเรียน (8 Dec 2026, migrations sv_classroom + sv_classroom_data): who records / reads / fixes, forged values, photos, push
do $sv$
declare r text := ''; v_adm uuid; v_hr uuid; v_oth uuid; v_par uuid; v_pen uuid; v_exe uuid; v_room text; v_home text; v_id uuid := gen_random_uuid(); v_id2 uuid := gen_random_uuid();
  ok boolean; m text; n int; p jsonb;
  good jsonb := '{"light":[{"id":"l2","count":2}],"clean":[{"id":"c1"}],"desk":[{"id":"d1"}],"media":[{"id":"m1"},{"id":"m4"}],"air":[{"id":"a1"}]}';
  fine jsonb := '{"light":[{"id":"l1"}],"clean":[{"id":"c1"}],"desk":[{"id":"d1"}],"media":[{"id":"m1"}],"air":[{"id":"a1"}]}';
begin
  select id into v_adm from public.profiles where role = 'admin' limit 1;
  select t.user_id, r.code, t.grade || '/' || t.room into v_hr, v_room, v_home
    from public.teacher_rooms t join public.profiles pr on pr.id = t.user_id and pr.role = 'teacher'
    join public.sv_rooms r on (t.grade || '/' || t.room) = any(r.homes) limit 1;
  select pr.id into v_oth from public.profiles pr where pr.role = 'teacher' and pr.id <> v_hr
    and not exists (select 1 from public.teacher_rooms t, public.sv_rooms r where t.user_id = pr.id and r.code = v_room and (t.grade || '/' || t.room) = any(r.homes)) limit 1;
  select id into v_par from public.profiles where role = 'parent' limit 1;
  select id into v_pen from public.profiles where role = 'pending' limit 1;
  select id into v_exe from public.profiles where role = 'executive' limit 1;
  delete from public.sv_roles;
  update public.sv_settings set open_from = (now() at time zone 'Asia/Bangkok')::date - 30, open_to = (now() at time zone 'Asia/Bangkok')::date + 30;
  if v_hr is null or v_oth is null then r := r || E'
' || concat_ws(' | ', 'skipped: no homeroom teacher of a listed room', 'PASS', ''); raise exception 'skipped: no homeroom teacher of a listed room'; end if;
  p := jsonb_build_object('id', v_id, 'room', v_room, 'date', (now() at time zone 'Asia/Bangkok')::date, 'time', '09:30', 'position', 'ครูผู้สอน', 'picks', good, 'advice', '["v5"]');

  -- other teacher records (any staff may supervise)
  perform set_config('request.jwt.claims', json_build_object('sub', v_oth, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.sv_room_save(p || '{"picks":{"light":[{"id":"zz"}],"clean":[{"id":"c1"}],"desk":[{"id":"d1"}],"media":[{"id":"m1"}],"air":[{"id":"a1"}]}}'); ok := false; exception when others then ok := true; end;
  r := r || E'
' || concat_ws(' | ', 'forged option id refused', case when ok then 'PASS' else 'FAIL' end, '');
  begin perform public.sv_room_save(p || '{"picks":{"light":[{"id":"l2","count":0}],"clean":[{"id":"c1"}],"desk":[{"id":"d1"}],"media":[{"id":"m1"}],"air":[{"id":"a1"}]}}'); ok := false; exception when others then ok := true; end;
  begin perform public.sv_room_save(p || '{"picks":{"light":[{"id":"l2","count":100}],"clean":[{"id":"c1"}],"desk":[{"id":"d1"}],"media":[{"id":"m1"}],"air":[{"id":"a1"}]}}'); ok := ok and false; exception when others then ok := ok and true; end;
  r := r || E'
' || concat_ws(' | ', 'count 0 / 100 refused', case when ok then 'PASS' else 'FAIL' end, '');
  begin perform public.sv_room_save(p || jsonb_build_object('date', (now() at time zone 'Asia/Bangkok')::date + 1)); ok := false; exception when others then ok := true; end;
  begin perform public.sv_room_save(p || jsonb_build_object('date', (now() at time zone 'Asia/Bangkok')::date - 8)); ok := ok and false; exception when others then ok := ok and true; end;
  r := r || E'
' || concat_ws(' | ', 'date +1 / -8 refused', case when ok then 'PASS' else 'FAIL' end, '');
  begin perform public.sv_room_save(p || '{"position":"ผู้ตรวจ"}'); ok := false; exception when others then ok := true; end;
  r := r || E'
' || concat_ws(' | ', 'unknown position refused', case when ok then 'PASS' else 'FAIL' end, '');
  begin perform public.sv_room_save(p - 'picks' || '{"picks":{"light":[{"id":"l1"}]}}'); ok := false; exception when others then ok := true; end;
  r := r || E'
' || concat_ws(' | ', 'missing aspect refused', case when ok then 'PASS' else 'FAIL' end, '');
  m := ''; begin perform public.sv_room_save(p); exception when others then m := sqlerrm; end;
  r := r || E'
' || concat_ws(' | ', 'control: teacher saves a check', case when m = '' then 'PASS' else 'FAIL' end, m);
  m := ''; begin perform public.sv_room_save(p); exception when others then m := sqlerrm; end;
  r := r || E'
' || concat_ws(' | ', 'same id again by the same user = ok (retry)', case when m = '' then 'PASS' else 'FAIL' end, m);
  select count(*) into n from public.sv_room_checks where id = v_id and status = 'open' and items->0->'picks'->0->>'label' = 'หลอดไฟขาด';
  r := r || E'
' || concat_ws(' | ', 'status open + labels copied from the form', case when n = 1 then 'PASS' else 'FAIL' end, '');
  begin perform public.sv_room_photos(v_id, array[v_id || '/p-x.jpg']); ok := false; exception when others then ok := true; end;
  r := r || E'
' || concat_ws(' | ', 'photo not uploaded refused', case when ok then 'PASS' else 'FAIL' end, '');
  begin perform public.sv_room_fix(v_id, 'แก้แล้ว', null); ok := true; exception when others then ok := false; end;
  r := r || E'
' || concat_ws(' | ', 'control: the supervisor may mark fixed', case when ok then 'PASS' else 'FAIL' end, '');
  m := ''; begin perform public.sv_room_save(p || jsonb_build_object('id', v_id2, 'picks', fine)); exception when others then m := sqlerrm; end;
  r := r || E'
' || concat_ws(' | ', 'all fine = status ok', case when m = '' and exists (select 1 from public.sv_room_checks where id = v_id2 and status = 'ok') then 'PASS' else 'FAIL' end, m);
  begin perform public.sv_room_cancel(v_id2, 'ทดสอบ'); ok := false; exception when insufficient_privilege then ok := true; end;
  r := r || E'
' || concat_ws(' | ', 'teacher cannot cancel', case when ok then 'PASS' else 'FAIL' end, '');
  begin perform public.sv_settings_save('{}'); ok := false; exception when insufficient_privilege then ok := true; end;
  begin perform public.sv_role_set(v_oth, true); ok := ok and false; exception when insufficient_privilege then ok := ok and true; end;
  begin perform public.sv_room_upsert('{"code":"X1"}'); ok := ok and false; exception when insufficient_privilege then ok := ok and true; end;
  r := r || E'
' || concat_ws(' | ', 'teacher cannot change settings / roles / rooms', case when ok then 'PASS' else 'FAIL' end, '');
  begin insert into public.sv_room_checks (id, room_code, at_date, term, position, items, status, by_user, by_name)
    values (gen_random_uuid(), v_room, current_date, '2/2569', 'x', '[]', 'ok', v_oth, 'x'); ok := false; exception when others then ok := true; end;
  r := r || E'
' || concat_ws(' | ', 'no direct insert into sv_room_checks', case when ok then 'PASS' else 'FAIL' end, '');
  reset role;
  select count(*) into n from public.notices where tag = 'sv-issue' and url = '#/sv/' || v_id;
  r := r || E'
' || concat_ws(' | ', 'notice to homeroom accounts only', case when n >= 1 and not exists (select 1 from public.notices where tag = 'sv-issue' and url = '#/sv/' || v_id
    and user_id not in (select t.user_id from public.teacher_rooms t where (t.grade || '/' || t.room) = any((select homes from public.sv_rooms where code = v_room)))) then 'PASS' else 'FAIL' end, n || ' notices');

  -- a third check with a problem, for the homeroom teacher's fix right
  update public.sv_room_checks set status = 'open', fixed_by = null where id = v_id;
  perform set_config('request.jwt.claims', json_build_object('sub', v_hr, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.sv_room_checks where id in (v_id, v_id2);
  r := r || E'
' || concat_ws(' | ', 'homeroom teacher reads checks of own room', case when n = 2 then 'PASS' else 'FAIL' end, n || '/2');
  r := r || E'
' || concat_ws(' | ', 'homeroom may upload a fix photo', case when private.sv_upload_ok(v_id || '/fix-a.jpg') and not private.sv_upload_ok(v_id || '/p-a.jpg') then 'PASS' else 'FAIL' end, '');
  begin perform public.sv_room_fix(v_id, 'x', null); ok := false; exception when others then ok := true; end;
  r := r || E'
' || concat_ws(' | ', 'fix note too short refused', case when ok then 'PASS' else 'FAIL' end, '');
  m := ''; begin perform public.sv_room_fix(v_id, 'เปลี่ยนหลอดไฟแล้ว', null); exception when others then m := sqlerrm; end;
  r := r || E'
' || concat_ws(' | ', 'control: homeroom teacher marks fixed', case when m = '' then 'PASS' else 'FAIL' end, m);
  reset role;
  select id into v_oth from public.profiles pr where pr.role = 'teacher' and pr.id not in (v_hr, v_oth)
    and not exists (select 1 from public.teacher_rooms t where t.user_id = pr.id and (t.grade || '/' || t.room) = any((select homes from public.sv_rooms where code = v_room))) limit 1;
  update public.sv_room_checks set status = 'open' where id = v_id;
  perform set_config('request.jwt.claims', json_build_object('sub', v_oth, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.sv_room_checks where id in (v_id, v_id2);
  r := r || E'
' || concat_ws(' | ', 'unrelated teacher reads nothing', case when n = 0 then 'PASS' else 'FAIL' end, n::text);
  begin perform public.sv_room_fix(v_id, 'แก้แล้วนะ', null); ok := false; exception when insufficient_privilege then ok := true; end;
  r := r || E'
' || concat_ws(' | ', 'unrelated teacher cannot mark fixed', case when ok then 'PASS' else 'FAIL' end, '');
  r := r || E'
' || concat_ws(' | ', 'unrelated teacher cannot upload', case when not private.sv_upload_ok(v_id || '/fix-a.jpg') then 'PASS' else 'FAIL' end, '');
  reset role;
  foreach v_adm in array array[v_par, v_pen] loop
    continue when v_adm is null;
    perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select (select count(*) from public.sv_room_checks) + (select count(*) from public.sv_rooms) + (select count(*) from public.sv_settings) into n;
    begin perform public.sv_room_save(p || jsonb_build_object('id', gen_random_uuid())); ok := false; exception when insufficient_privilege then ok := true; end;
    reset role;
    r := r || E'
' || concat_ws(' | ', 'parent / pending: 0 rows, cannot record', case when n = 0 and ok then 'PASS' else 'FAIL' end, n::text);
  end loop;
  select id into v_adm from public.profiles where role = 'admin' limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  m := ''; begin perform public.sv_role_set(v_oth, true); perform public.sv_room_cancel(v_id2, 'บันทึกผิดห้อง'); exception when others then m := sqlerrm; end;
  r := r || E'
' || concat_ws(' | ', 'control: admin sets a leader + cancels', case when m = '' then 'PASS' else 'FAIL' end, m);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_oth, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.sv_room_checks where id in (v_id, v_id2);
  reset role;
  r := r || E'
' || concat_ws(' | ', 'leader reads every check', case when n = 2 then 'PASS' else 'FAIL' end, n || '/2');
  if v_exe is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', v_exe, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.sv_room_checks where id in (v_id, v_id2);
    begin perform public.sv_room_save(p || jsonb_build_object('id', gen_random_uuid())); ok := false; exception when insufficient_privilege then ok := true; end;
    reset role;
    r := r || E'
' || concat_ws(' | ', 'executive reads all, cannot record unless leader', case when n = 2 and ok then 'PASS' else 'FAIL' end, n::text);
  end if;
  r := r || E'
' || concat_ws(' | ', 'tables: RLS on, select only, guard, no anon', case when (select count(*) from pg_class c where c.relname in ('sv_rooms','sv_settings','sv_roles','sv_room_checks') and c.relnamespace = 'public'::regnamespace and c.relrowsecurity) = 4
    and not exists (select 1 from information_schema.role_table_grants g where g.table_name like 'sv\_%' and (g.grantee = 'anon' or (g.grantee = 'authenticated' and g.privilege_type <> 'SELECT')))
    and (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid where t.tgname = 'zz_readonly_guard' and c.relname like 'sv\_%') = 4 then 'PASS' else 'FAIL' end, '');
  r := r || E'
' || concat_ws(' | ', 'RPCs: definer, search_path empty, no anon', case when not exists (select 1 from pg_proc where proname like 'sv\_%' and pronamespace = 'public'::regnamespace
    and (not prosecdef or not ('search_path=""' = any(proconfig)) or has_function_privilege('anon', oid, 'execute'))) then 'PASS' else 'FAIL' end, '');
  r := r || E'
' || concat_ws(' | ', 'bucket sv-photos private', case when exists (select 1 from storage.buckets where id = 'sv-photos' and not public) then 'PASS' else 'FAIL' end, '');
  raise exception 'ROLLED BACK (nothing saved). % PASS / % FAIL%', (length(r) - length(replace(r, '| PASS |', ''))) / 8, (length(r) - length(replace(r, '| FAIL |', ''))) / 8, r;
end $sv$;
