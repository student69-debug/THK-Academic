-- Check for migration acad_drive (security section 98). Run in the SQL Editor AFTER the migration.
-- One block; it ends with an error on purpose so nothing is kept. Read the PASS / FAIL lines in the error.
do $$
declare r text := ''; ok boolean; c record; t uuid; lead uuid; p text;
begin
  ok := (select bool_and(relrowsecurity) from pg_class where oid in ('private.acad_drive_config'::regclass, 'private.acad_drive_files'::regclass))
    and not has_table_privilege('authenticated', 'private.acad_drive_files', 'select') and not has_table_privilege('authenticated', 'private.acad_drive_config', 'select');
  r := r || E'\n' || case when ok then 'PASS' else 'FAIL' end || ' 1 config + file list: RLS on, users cannot read';
  ok := (select not prosecdef and 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.acad_file_read'::regproc)
    and has_function_privilege('authenticated', 'public.acad_file_read(text,text)', 'execute')
    and not has_function_privilege('anon', 'public.acad_file_read(text,text)', 'execute');
  r := r || E'\n' || case when ok then 'PASS' else 'FAIL' end || ' 2 acad_file_read = invoker (caller''s RLS), no anon';
  ok := not has_function_privilege('authenticated', 'public.acad_drive_cfg()', 'execute')
    and not has_function_privilege('authenticated', 'public.acad_drive_find(text,text)', 'execute')
    and not has_function_privilege('authenticated', 'public.acad_drive_done(text,text,text,text,uuid,text,bigint)', 'execute')
    and not has_function_privilege('authenticated', 'public.acad_drive_take(text)', 'execute')
    and not has_function_privilege('authenticated', 'public.acad_drive_owner(text,text)', 'execute')
    and not has_function_privilege('anon', 'public.acad_drive_cfg()', 'execute');
  r := r || E'\n' || case when ok then 'PASS' else 'FAIL' end || ' 3 service-only functions not callable by users';
  ok := position('acad_file_owned' in pg_get_functiondef('public.lp_save'::regproc)) > 0
    and position('acad_file_owned' in pg_get_functiondef('public.sv_room_photos'::regproc)) > 0
    and position('acad_file_owned' in pg_get_functiondef('public.sv_room_fix'::regproc)) > 0
    and position('acad_drive_files' in pg_get_functiondef('private.lp_upload_ok'::regproc)) > 0
    and position('acad_drive_files' in pg_get_functiondef('private.sv_upload_ok'::regproc)) > 0;
  r := r || E'\n' || case when ok then 'PASS' else 'FAIL' end || ' 4 save checks accept files already in Drive';
  ok := exists (select 1 from pg_policy where polrelid = 'storage.objects'::regclass and polname = 'lesson plans read'
                 and pg_get_expr(polqual, polrelid) like '%objects.name%');
  r := r || E'\n' || case when ok then 'PASS' else 'FAIL' end || ' 5 lesson-plan read policy uses the file name (bug fixed)';
  select * into c from public.sv_room_checks where cardinality(photos) > 0 and status <> 'cancelled' limit 1;
  if c.id is null then r := r || E'\nSKIP 6 no supervision check with a photo';
  else
    p := c.photos[1];
    select id into lead from public.profiles where coalesce((app_access->>'acad_admin')::boolean, false) limit 1;
    select pr.id into t from public.profiles pr where pr.role = 'teacher' and pr.id <> c.by_user
       and not exists (select 1 from public.teacher_rooms tr where tr.user_id = pr.id and (tr.grade || '/' || tr.room) = any (c.homes)) limit 1;
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', lead, 'role', 'authenticated')::text, true);
    ok := public.acad_file_read('sv-photos', p) and not public.acad_file_read('sv-photos', c.id || '/p-notlisted.jpg');
    perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated')::text, true);
    ok := ok and not public.acad_file_read('sv-photos', p);
    perform set_config('role', 'postgres', true);
    r := r || E'\n' || case when ok then 'PASS' else 'FAIL' end || ' 6 admin opens a listed photo, not an unlisted path; an unrelated teacher cannot';
  end if;
  ok := exists (select 1 from cron.job where jobname = 'acad-drive-sweep' and active);
  r := r || E'\n' || case when ok then 'PASS' else 'FAIL' end || ' 7 sweep job every 10 minutes';
  raise exception 'ROLLED BACK (nothing kept):%', r;
end $$;
