-- บันทึกหลังแผน checked with the 21-item form (migration lp_review_post, 23 Dec 2026). One block; ends with ROLLED BACK on purpose.
do $chk$
declare r text := ''; ok int := 0; bad int := 0; v_owner uuid; v_chk uuid; v_term text; v_id uuid; x jsonb; v_items jsonb;
begin
  select term into v_term from public.lp_settings where id = 1;
  select id into v_chk from public.profiles where coalesce((app_access->>'acad_admin')::boolean, false) and role not in ('pending','parent','security','intern') limit 1;
  select id into v_owner from public.profiles where role = 'teacher' and id <> v_chk and not coalesce((app_access->>'acad_admin')::boolean, false) limit 1;
  delete from public.lp_plans where user_id = v_owner and term = v_term;
  insert into public.lp_plans (user_id, name, term, kind, status, files, info) values (v_owner, 'ทดสอบ', v_term, 'plan', 'passed', '[{"path":"x/y.pdf","name":"a.pdf","size":1}]', '{"subject":"คณิต","code":"ค1","position":"ครู","rank":"ชำนาญการ"}');
  insert into public.lp_plans (user_id, name, term, kind, status, files) values (v_owner, 'ทดสอบ', v_term, 'post', 'sent', '[{"path":"x/z.pdf","name":"b.pdf","size":1}]') returning id into v_id;
  select jsonb_object_agg(k, true) into v_items from unnest(private.lp_items()) k;
  perform set_config('request.jwt.claims', json_build_object('sub', v_chk, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.lp_check(v_id, true, ''); r := r || E'\nFAIL 1 lp_check on post'; bad := bad + 1; exception when others then r := r || E'\nPASS 1 lp_check refuses บันทึกหลังแผน'; ok := ok + 1; end;
  begin perform public.lp_review(v_id, jsonb_build_object('items', v_items || '{"1.1":false,"2.1":false,"3.1":false,"4":false,"5":false}')); r := r || E'\nFAIL 2'; bad := bad + 1; exception when others then r := r || E'\nPASS 2 under 17 needs improvement'; ok := ok + 1; end;
  x := public.lp_review(v_id, jsonb_build_object('items', v_items || '{"1.1":false}'));
  reset role;
  if (x->>'passed')::boolean and (select status = 'passed' and info->>'subject' = 'คณิต' and (review->>'yes')::int = 20 from public.lp_plans where id = v_id) then r := r || E'\nPASS 3 post reviewed → passed, plan info copied'; ok := ok + 1; else r := r || E'\nFAIL 3 ' || x::text; bad := bad + 1; end if;
  if exists (select 1 from public.acad_notices where user_id = v_owner and title like 'บันทึกหลังแผน:%') then r := r || E'\nPASS 4 notice title บันทึกหลังแผน'; ok := ok + 1; else r := r || E'\nFAIL 4 notice'; bad := bad + 1; end if;
  if (select bool_and(p.prosecdef and 'search_path=""' = any(p.proconfig) and not has_function_privilege('anon', p.oid, 'execute')) from pg_proc p where p.oid in ('public.lp_review(uuid,jsonb)'::regprocedure, 'public.lp_check(uuid,boolean,text)'::regprocedure))
    then r := r || E'\nPASS 5 catalog'; ok := ok + 1; else r := r || E'\nFAIL 5 catalog'; bad := bad + 1; end if;
  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, r;
end $chk$;
