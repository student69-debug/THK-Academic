-- Security section 106: lesson-plans read policy follows the plan's file list; uploader sees own unsaved file.
-- One do-block for the SQL Editor: ends with an error ON PURPOSE that lists PASS / FAIL and rolls everything back.
do $$
declare r text := ''; v_t uuid; v_adm uuid; v_plan uuid; v_n int; v_def text; v_term text;
begin
  select pg_get_expr(polqual, polrelid) into v_def from pg_policy where polname = 'lesson plans read' and polrelid = 'storage.objects'::regclass;
  r := r || case when v_def like '%owner%' and v_def like '%files @>%' then 'PASS' else 'FAIL' end || ' 1 policy: owner or listed file' || chr(10);

  select term into v_term from public.lp_settings where id = 1;
  select p.id into v_t from public.profiles p where p.role = 'teacher'
    and not exists (select 1 from public.lp_plans x where x.user_id = p.id and x.term = v_term) limit 1;
  select p.id into v_adm from public.profiles p where coalesce((p.app_access->>'acad_admin')::boolean, false) and p.id <> v_t limit 1;
  v_plan := gen_random_uuid();
  insert into public.lp_plans (id, user_id, name, term, kind, files, status)
    values (v_plan, v_t, 'ทดสอบ', v_term, 'plan', jsonb_build_array(jsonb_build_object('path', v_plan || '/listed.pdf', 'name', 'a.pdf', 'size', 1)), 'draft');
  insert into storage.objects (bucket_id, name, owner) values
    ('lesson-plans', v_plan || '/listed.pdf', v_t), ('lesson-plans', v_plan || '/removed.pdf', v_t);

  -- an admin (not the uploader) reads the plan: listed file yes, file taken off the plan no
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_n from storage.objects where bucket_id = 'lesson-plans' and name = v_plan || '/listed.pdf';
  r := r || case when v_n = 1 then 'PASS' else 'FAIL' end || ' 2 a reader of the plan opens a listed file' || chr(10);
  select count(*) into v_n from storage.objects where bucket_id = 'lesson-plans' and name = v_plan || '/removed.pdf';
  r := r || case when v_n = 0 then 'PASS' else 'FAIL' end || ' 3 a file taken off the plan is closed' || chr(10);
  reset role;

  -- the uploader still sees their own unlisted file (so the page can delete it)
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_n from storage.objects where bucket_id = 'lesson-plans' and name = v_plan || '/removed.pdf';
  r := r || case when v_n = 1 then 'PASS' else 'FAIL' end || ' 4 uploader sees own unlisted file' || chr(10);
  reset role;

  raise exception 'ROLLED BACK (nothing saved)%', chr(10) || r;
end $$;
