-- run AFTER db/migrations/20261213040000_acad_news_upload_fix.sql. One block; ends with an error on purpose = rolled back.
do $$
declare r text := '';
  a uuid;
  t uuid;
  ok boolean;
begin
  select id into a from public.profiles where app_access->>'acad_admin' = 'true' and role not in ('pending', 'parent', 'security') limit 1;
  select id into t from public.profiles where role = 'teacher' and coalesce(app_access->>'acad_admin', '') <> 'true'
    and id not in (select user_id from public.acad_editors) limit 1;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  begin insert into storage.objects (bucket_id, name, owner) values ('acad-news', gen_random_uuid() || '/abc-1.jpg', a); ok := true; exception when others then ok := false; r := r || sqlerrm || chr(10); end;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' admin uploads a news picture' || chr(10);
  begin insert into storage.objects (bucket_id, name, owner) values ('acad-news', 'x/../a.jpg', a); ok := false; exception when others then ok := true; end;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' bad file name refused' || chr(10);
  perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated')::text, true);
  begin insert into storage.objects (bucket_id, name, owner) values ('acad-news', gen_random_uuid() || '/abc-1.jpg', t); ok := false; exception when others then ok := true; end;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' teacher (not ticked) cannot upload' || chr(10);
  raise exception 'ROLLED BACK%', chr(10) || r;
end $$;
