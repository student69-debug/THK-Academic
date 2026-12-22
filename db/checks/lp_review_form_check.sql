-- แผนการสอน: แบบบันทึกผลการตรวจสอบ 21 ข้อ (migration lp_review_form, 22 Dec 2026) — security section 112.
-- One block; runs in the SQL Editor too. Ends with an error on purpose that lists PASS / FAIL and rolls everything back.
do $chk$
declare r text := ''; ok int := 0; bad int := 0; v_owner uuid; v_chk uuid; v_other uuid; v_term text; v_id uuid; x jsonb; v_items jsonb; e text;
begin
  select term into v_term from public.lp_settings where id = 1;
  select id into v_chk from public.profiles where coalesce((app_access->>'acad_admin')::boolean, false) and role not in ('pending','parent','security','intern') limit 1;
  select id into v_owner from public.profiles where role = 'teacher' and id <> v_chk and not coalesce((app_access->>'acad_admin')::boolean, false) limit 1;
  select id into v_other from public.profiles where role = 'teacher' and id not in (v_owner, v_chk) and not coalesce((app_access->>'acad_admin')::boolean, false)
    and not exists (select 1 from public.lp_checkers c where c.user_id = profiles.id) limit 1;
  delete from public.lp_plans where user_id = v_owner and term = v_term;
  insert into public.lp_plans (user_id, name, term, kind, status, files) values (v_owner, 'ทดสอบ', v_term, 'plan', 'draft', '[{"path":"x/y.pdf","name":"a.pdf","size":1}]') returning id into v_id;
  select jsonb_object_agg(k, true) into v_items from unnest(private.lp_items()) k;

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.lp_send(v_id); r := r || E'\nFAIL 1 send without info'; bad := bad + 1; exception when others then r := r || E'\nPASS 1 send without info refused'; ok := ok + 1; end;
  x := public.lp_save(jsonb_build_object('kind', 'plan', 'info', jsonb_build_object('subject', '  คณิต  1 ', 'code', 'ค21101', 'position', 'ครู', 'rank', 'ชำนาญการ')));
  if x->'info'->>'subject' = 'คณิต 1' or x->'info'->>'subject' = 'คณิต  1' then r := r || E'\nPASS 2 info saved trimmed'; ok := ok + 1; else r := r || E'\nFAIL 2 info ' || coalesce(x->>'info', 'null'); bad := bad + 1; end if;
  begin perform public.lp_save(jsonb_build_object('kind', 'post', 'info', jsonb_build_object('subject', 'x'))); r := r || E'\nFAIL 3 post info'; bad := bad + 1; exception when others then r := r || E'\nPASS 3 info on บันทึกหลังแผน refused'; ok := ok + 1; end;
  begin perform public.lp_send(v_id); r := r || E'\nPASS 4 send with info'; ok := ok + 1; exception when others then get stacked diagnostics e = returned_sqlstate; r := r || E'\nFAIL 4 send ' || e; bad := bad + 1; end;
  begin perform public.lp_review(v_id, jsonb_build_object('items', v_items)); r := r || E'\nFAIL 5 owner reviewed'; bad := bad + 1; exception when others then r := r || E'\nPASS 5 owner cannot review'; ok := ok + 1; end;
  reset role;
  if v_other is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true); set local role authenticated;
    begin perform public.lp_review(v_id, jsonb_build_object('items', v_items)); r := r || E'\nFAIL 6 other teacher reviewed'; bad := bad + 1; exception when others then r := r || E'\nPASS 6 other teacher refused'; ok := ok + 1; end;
    reset role;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_chk, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.lp_check(v_id, true, ''); r := r || E'\nFAIL 7 lp_check on plan'; bad := bad + 1; exception when others then r := r || E'\nPASS 7 lp_check refuses plans'; ok := ok + 1; end;
  begin perform public.lp_review(v_id, jsonb_build_object('items', v_items - '9.3')); r := r || E'\nFAIL 8 missing item'; bad := bad + 1;
  exception when others then get stacked diagnostics e = message_text; if e like '%9.3%' then r := r || E'\nPASS 8 missing 9.3 named'; ok := ok + 1; else r := r || E'\nFAIL 8 ' || e; bad := bad + 1; end if; end;
  begin perform public.lp_review(v_id, jsonb_build_object('items', v_items || '{"1.1":"true"}')); r := r || E'\nFAIL 9 string value'; bad := bad + 1; exception when others then r := r || E'\nPASS 9 string "true" refused'; ok := ok + 1; end;
  -- 16 มี without improvement text → refused
  begin perform public.lp_review(v_id, jsonb_build_object('items', v_items || '{"1.1":false,"2.1":false,"3.1":false,"4":false,"5":false}')); r := r || E'\nFAIL 10 16 yes no improve'; bad := bad + 1;
  exception when others then r := r || E'\nPASS 10 under 17 needs improvement text'; ok := ok + 1; end;
  x := public.lp_review(v_id, jsonb_build_object('items', v_items || '{"1.1":false,"2.1":false,"3.1":false,"4":false,"5":false}', 'improve', 'ข้อ 1.1 ข้อ 2.1', 'notes', '{"1.1":"  เพิ่มมาตรฐาน ","2.2":" "}', 'style', '  5E  '));
  reset role;
  if (x->>'passed')::boolean = false and (select status = 'returned' and check_note = 'ข้อ 1.1 ข้อ 2.1' and review->'notes' = '{"1.1":"เพิ่มมาตรฐาน"}' and review->>'style' = '5E' and (review->>'yes')::int = 16 from public.lp_plans where id = v_id)
    then r := r || E'\nPASS 11 16 yes → returned, notes trimmed, blank dropped'; ok := ok + 1; else r := r || E'\nFAIL 11 ' || x::text; bad := bad + 1; end if;
  update public.lp_plans set status = 'sent' where id = v_id;
  perform set_config('request.jwt.claims', json_build_object('sub', v_chk, 'role', 'authenticated')::text, true); set local role authenticated;
  x := public.lp_review(v_id, jsonb_build_object('items', v_items || '{"1.1":false,"2.1":false,"3.1":false,"4":false}'));
  reset role;
  if (x->>'passed')::boolean and (select status from public.lp_plans where id = v_id) = 'passed' then r := r || E'\nPASS 12 17 yes → passed'; ok := ok + 1; else r := r || E'\nFAIL 12 ' || x::text; bad := bad + 1; end if;
  if (select p.prosecdef and 'search_path=""' = any(p.proconfig) and not has_function_privilege('anon', p.oid, 'execute') and has_function_privilege('authenticated', p.oid, 'execute')
        and not has_function_privilege('authenticated', 'private.lp_items()', 'execute') from pg_proc p where p.oid = 'public.lp_review(uuid,jsonb)'::regprocedure)
    then r := r || E'\nPASS 13 catalog: definer, search_path, no anon, lp_items closed'; ok := ok + 1; else r := r || E'\nFAIL 13 catalog'; bad := bad + 1; end if;
  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, r;
end $chk$;
