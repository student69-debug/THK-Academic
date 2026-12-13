-- security section 100: ข่าวสารและประกาศ + ปฏิทิน. Run in the SQL Editor AFTER db/migrations/20261213030000_acad_news_calendar.sql.
-- One block; ends with an error on purpose that lists PASS / FAIL and rolls everything back.
do $$
declare r text := '';
  a uuid;
  t uuid;
  p uuid;
  nid uuid := gen_random_uuid();
  eid uuid;
  n int;
  ok boolean;
  x jsonb;
begin
  select id into a from public.profiles where app_access->>'acad_admin' = 'true' and role not in ('pending', 'parent', 'security') limit 1;
  select id into t from public.profiles where role = 'teacher' and coalesce(app_access->>'acad_admin', '') <> 'true'
    and id not in (select user_id from public.acad_editors) limit 1;
  select id into p from public.profiles where role = 'parent' limit 1;
  perform set_config('role', 'authenticated', true);

  perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated')::text, true);
  begin perform public.acad_news_save(jsonb_build_object('id', nid, 'title', 'x')); ok := false; exception when others then ok := true; end;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' teacher (not ticked) cannot post news' || chr(10);
  begin perform public.acad_editor_set(t, true); ok := false; exception when others then ok := true; end;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' teacher cannot tick editors' || chr(10);

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  x := public.acad_news_save(jsonb_build_object('id', nid, 'title', 'ทดสอบข่าว', 'body', 'เนื้อหา', 'pinned', true));
  select count(*) into n from public.acad_news where id = nid and pinned;
  r := r || case when n = 1 then 'PASS' else 'FAIL' end || ' admin posts news' || chr(10);
  begin perform public.acad_news_save(jsonb_build_object('id', nid, 'title', 'x', 'files', jsonb_build_array(jsonb_build_object('path', nid || '/abc.jpg', 'name', 'a.jpg')))); ok := false;
  exception when others then ok := true; end;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' file not uploaded refused' || chr(10);
  begin perform public.acad_news_save(jsonb_build_object('id', nid, 'title', 'x', 'files', jsonb_build_array(jsonb_build_object('path', '../x.jpg', 'name', 'a')))); ok := false;
  exception when others then ok := true; end;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' bad file path refused' || chr(10);
  perform public.acad_editor_set(t, true);

  perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated')::text, true);
  x := public.acad_event_save(jsonb_build_object('title', 'สอบกลางภาค', 'start_date', '2027-01-10', 'end_date', '2027-01-12', 'kind', 'exam'));
  eid := private.as_uuid(x->>'id');
  select count(*) into n from public.acad_events where id = eid and end_date = '2027-01-12';
  r := r || case when n = 1 then 'PASS' else 'FAIL' end || ' ticked teacher adds an event' || chr(10);
  begin perform public.acad_event_save(jsonb_build_object('title', 'x', 'start_date', '2027-01-10', 'end_date', '2027-01-01')); ok := false; exception when others then ok := true; end;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' end before start refused' || chr(10);
  begin insert into public.acad_events (title, start_date, end_date) values ('x', current_date, current_date); ok := false; exception when others then ok := true; end;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' no direct insert' || chr(10);
  perform public.acad_event_delete(eid);
  select count(*) into n from public.acad_events where id = eid;
  r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' delete event' || chr(10);

  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  select count(*) into n from public.acad_news;
  begin perform public.acad_event_save(jsonb_build_object('title', 'x', 'start_date', '2027-01-10')); ok := false; exception when others then ok := true; end;
  r := r || case when ok and n = 0 then 'PASS' else 'FAIL' end || ' parent reads 0 news, cannot post' || chr(10);

  perform set_config('role', 'postgres', true);
  select count(*) into n from public.acad_history where menu in ('news', 'cal') and at > now() - interval '1 minute';
  r := r || case when n >= 4 then 'PASS' else 'FAIL' end || ' history lines written (' || n || ')' || chr(10);
  select bool_and(f.prosecdef and 'search_path=""' = any(f.proconfig) and not has_function_privilege('anon', f.oid, 'execute')) into ok
    from pg_proc f where f.pronamespace = 'public'::regnamespace and f.proname in ('acad_editor_set', 'acad_news_save', 'acad_news_delete', 'acad_event_save', 'acad_event_delete');
  select ok and bool_and(c.relrowsecurity) into ok from pg_class c where c.oid in ('public.acad_news'::regclass, 'public.acad_events'::regclass, 'public.acad_editors'::regclass);
  select ok and not b.public into ok from storage.buckets b where b.id = 'acad-news';
  r := r || case when ok then 'PASS' else 'FAIL' end || ' definer + search_path, no anon, RLS on, bucket private' || chr(10);
  ok := pg_get_functiondef('private.push_notify'::regproc) like '%academic|news|cal%'
    and pg_get_functiondef('public.drive_sync_target'::regproc) like '%acad-news%';
  r := r || case when ok then 'PASS' else 'FAIL' end || ' push routing + Drive folder patched' || chr(10);
  raise exception 'ROLLED BACK%', chr(10) || r;
end $$;
