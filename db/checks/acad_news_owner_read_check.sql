-- Security section 105: acad-news uploader sees / deletes own unsaved file; other staff still see only listed files.
-- One do-block for the SQL Editor: ends with an error ON PURPOSE that lists PASS / FAIL and rolls everything back.
do $$
declare r text := ''; v_ed uuid; v_teacher uuid; v_news uuid := gen_random_uuid(); v_n int; v_def text;
begin
  select pg_get_expr(polqual, polrelid) into v_def from pg_policy where polname = 'acad news read' and polrelid = 'storage.objects'::regclass;
  r := r || case when v_def like '%owner%' and v_def like '%files @>%' then 'PASS' else 'FAIL' end || ' 1 policy: owner or listed file' || chr(10);

  select p.id into v_ed from public.profiles p where coalesce((p.app_access->>'acad_admin')::boolean, false) limit 1;
  select p.id into v_teacher from public.profiles p where p.role = 'teacher' and p.id <> v_ed limit 1;
  insert into storage.objects (bucket_id, name, owner) values ('acad-news', v_news || '/unsaved.jpg', v_ed);

  perform set_config('request.jwt.claims', json_build_object('sub', v_ed, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_n from storage.objects where bucket_id = 'acad-news' and name = v_news || '/unsaved.jpg';
  r := r || case when v_n = 1 then 'PASS' else 'FAIL' end || ' 2 uploader sees own unsaved file' || chr(10);
  reset role;
  -- storage blocks DELETE from SQL, so check the delete rule by its text (owner) instead of deleting
  select count(*) into v_n from pg_policy where polname = 'acad news delete' and polrelid = 'storage.objects'::regclass and pg_get_expr(polqual, polrelid) like '%owner%';
  r := r || case when v_n = 1 then 'PASS' else 'FAIL' end || ' 3 uploader may delete own file (delete rule = owner)' || chr(10);

  insert into storage.objects (bucket_id, name, owner) values ('acad-news', v_news || '/other.jpg', v_ed);
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_n from storage.objects where bucket_id = 'acad-news' and name = v_news || '/other.jpg';
  r := r || case when v_n = 0 then 'PASS' else 'FAIL' end || ' 4 another teacher cannot see an unlisted file' || chr(10);
  reset role;

  raise exception 'ROLLED BACK (nothing saved)%', chr(10) || r;
end $$;
