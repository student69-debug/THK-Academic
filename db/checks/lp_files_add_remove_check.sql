-- Security section 107: lesson-plan files are added / removed one change at a time on the current row.
-- One do-block for the SQL Editor: ends with an error ON PURPOSE that lists PASS / FAIL and rolls everything back.
do $$
declare r text := ''; v_t uuid; v_o uuid; v_term text; v_id uuid; j jsonb; v_n int; ok boolean;
begin
  r := r || case when (select prosecdef and 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.lp_save'::regproc)
    and not has_function_privilege('anon', 'public.lp_save(jsonb)', 'execute') then 'PASS' else 'FAIL' end || ' 1 definer, search_path, no anon' || chr(10);

  select term into v_term from public.lp_settings where id = 1;
  select p.id into v_t from public.profiles p where p.role = 'teacher'
    and not exists (select 1 from public.lp_plans x where x.user_id = p.id and x.term = v_term and x.kind = 'plan') limit 1;
  select p.id into v_o from public.profiles p where p.role = 'teacher' and p.id <> v_t limit 1;

  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.lp_save('{"kind":"plan"}'); v_id := (j->>'id')::uuid;
  reset role;
  insert into storage.objects (bucket_id, name, owner) values
    ('lesson-plans', v_id || '/aaa.pdf', v_t), ('lesson-plans', v_id || '/bbb.pdf', v_t), ('lesson-plans', v_id || '/ccc.pdf', v_o);

  set local role authenticated;
  perform public.lp_save(jsonb_build_object('kind', 'plan', 'add', jsonb_build_array(jsonb_build_object('path', v_id || '/aaa.pdf', 'name', 'a.pdf', 'size', 1))));
  -- second tab: it never saw aaa, sends only its own file
  j := public.lp_save(jsonb_build_object('kind', 'plan', 'add', jsonb_build_array(jsonb_build_object('path', v_id || '/bbb.pdf', 'name', 'b.pdf', 'size', 1))));
  r := r || case when jsonb_array_length(j->'files') = 2 then 'PASS' else 'FAIL' end || ' 2 two adds from different tabs keep both files' || chr(10);
  j := public.lp_save(jsonb_build_object('kind', 'plan', 'add', jsonb_build_array(jsonb_build_object('path', v_id || '/bbb.pdf', 'name', 'b.pdf', 'size', 1))));
  r := r || case when jsonb_array_length(j->'files') = 2 then 'PASS' else 'FAIL' end || ' 3 the same file added twice is listed once' || chr(10);
  j := public.lp_save(jsonb_build_object('kind', 'plan', 'remove', jsonb_build_array(v_id || '/aaa.pdf')));
  r := r || case when jsonb_array_length(j->'files') = 1 and j->'files'->0->>'path' = v_id || '/bbb.pdf' then 'PASS' else 'FAIL' end || ' 4 remove takes off only that file' || chr(10);
  ok := false;
  begin
    perform public.lp_save(jsonb_build_object('kind', 'plan', 'add', jsonb_build_array(jsonb_build_object('path', v_id || '/ccc.pdf', 'name', 'c.pdf', 'size', 1))));
  exception when others then ok := true; end;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' 5 a file uploaded by someone else is refused' || chr(10);
  reset role;

  raise exception 'ROLLED BACK (nothing saved)%', chr(10) || r;
end $$;
