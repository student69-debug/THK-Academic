-- Security section 104: acad-news read policy follows the news' file list. One do-block for the SQL Editor:
-- it ends with an error ON PURPOSE that lists PASS / FAIL and rolls everything back.
do $$
declare r text := ''; v_admin uuid; v_teacher uuid; v_news uuid := gen_random_uuid(); v_n int; v_def text;
begin
  select pg_get_expr(polqual, polrelid) into v_def from pg_policy where polname = 'acad news read' and polrelid = 'storage.objects'::regclass;
  r := r || case when v_def like '%files @>%' then 'PASS' else 'FAIL' end || ' 1 policy checks the file list' || chr(10);

  select p.id into v_admin from public.profiles p where coalesce((p.app_access->>'acad_admin')::boolean, false) limit 1;
  select p.id into v_teacher from public.profiles p where p.role = 'teacher' limit 1;
  insert into public.acad_news (id, title, body, files, aud_staff, aud_grades, by_user, by_name)
    values (v_news, 'ทดสอบสิทธิ์ไฟล์', '', jsonb_build_array(jsonb_build_object('path', v_news || '/listed.jpg', 'name', 'a.jpg')), true, '{}', v_admin, 'ทดสอบ');
  insert into storage.objects (bucket_id, name, owner) values ('acad-news', v_news || '/listed.jpg', v_admin), ('acad-news', v_news || '/removed.jpg', v_admin);

  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_n from storage.objects where bucket_id = 'acad-news' and name = v_news || '/listed.jpg';
  r := r || case when v_n = 1 then 'PASS' else 'FAIL' end || ' 2 staff read a file the news lists' || chr(10);
  select count(*) into v_n from storage.objects where bucket_id = 'acad-news' and name = v_news || '/removed.jpg';
  r := r || case when v_n = 0 then 'PASS' else 'FAIL' end || ' 3 a file no longer in the news is closed' || chr(10);
  reset role;

  raise exception 'ROLLED BACK (nothing saved)%', chr(10) || r;
end $$;
