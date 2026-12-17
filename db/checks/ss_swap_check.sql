-- จัดสอนแทน + แลกคาบ check (security section 110, 16 Dec 2026). Run in the SQL Editor (or execute_sql);
-- ends with an error on purpose that lists PASS / FAIL and rolls back.
-- Block 1 (Task 1): clash check, ranking, swap options, reasons, catalog.
do $$
declare r text := ''; ta uuid; tb uuid; sl record; sb record; c record; wk date; d date; d2 date; lv uuid; it uuid; it2 uuid;
  n int; ok boolean; j jsonb; today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  select * into c from private.ss_term();
  wk := date_trunc('week', today + 7)::date;   -- Monday of next week
  -- A teaches g/r at (day, p); B (another confirmed account) teaches the same g/r on another weekday
  select s.*, n.user_id u into sl from public.tt_slots s join public.tt_teachers n on n.year = s.year and n.term = s.term and n.name = s.teacher and n.confirmed and n.user_id is not null
    where s.year = c.y and s.term = c.t and s.kind = 'class' and s.day between 1 and 5
      and exists (select 1 from public.tt_slots s2 join public.tt_teachers n2 on n2.year = s2.year and n2.term = s2.term and n2.name = s2.teacher and n2.confirmed and n2.user_id is not null and n2.user_id <> n.user_id
        where s2.year = s.year and s2.term = s.term and s2.kind = 'class' and s2.grade = s.grade and s2.room = s.room and s2.day between 1 and 5 and s2.day <> s.day
          and private.ss_busy(n2.user_id, wk + s.day - 1, s.period) = '' and private.ss_busy(n.user_id, wk + s2.day - 1, s2.period) = '')
    order by s.grade, s.room, s.day, s.period limit 1;
  if sl is null then raise exception 'ROLLED BACK · SKIP no A/B pair in the timetable'; end if;
  ta := sl.u; d := wk + sl.day - 1;
  select s2.*, n2.user_id u into sb from public.tt_slots s2 join public.tt_teachers n2 on n2.year = s2.year and n2.term = s2.term and n2.name = s2.teacher and n2.confirmed and n2.user_id is not null and n2.user_id <> ta
    where s2.year = c.y and s2.term = c.t and s2.kind = 'class' and s2.grade = sl.grade and s2.room = sl.room and s2.day between 1 and 5 and s2.day <> sl.day
      and private.ss_busy(n2.user_id, d, sl.period) = '' and private.ss_busy(ta, wk + s2.day - 1, s2.period) = '' limit 1;
  tb := sb.u; d2 := wk + sb.day - 1;
  insert into public.ss_leaves (user_id, kind, from_date, to_date, by_name) values (ta, 'personal', d, d, 'check') returning id into lv;
  insert into public.ss_subs (leave_id, day, period, grade, room, subject, orig_user) values (lv, d, sl.period, sl.grade, sl.room, sl.subject, ta) returning id into it;

  r := r || case when private.ss_busy(tb, d, sl.period, array[it]) = '' then 'PASS' else 'FAIL' end || ' B free at A''s period' || E'\n';
  select count(*) into n from private.ss_swap_options(it) o where o.user_id = tb and o.swap_day = d2 and o.swap_period = sb.period;
  r := r || case when n = 1 then 'PASS' else 'FAIL' end || ' swap option B at (d2, p2) listed' || E'\n';
  select count(*) into n from private.ss_swap_options(it) o
    where o.grade <> sl.grade or o.room <> sl.room or o.swap_day < today or o.swap_day = d or date_trunc('week', o.swap_day) <> date_trunc('week', d) or o.user_id = ta;
  r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' every option: same class, same week, not in the leave, not A' || E'\n';

  update public.ss_subs set kind = 'swap', status = 'assigned', sub_user = tb, swap_day = d2, swap_period = sb.period, swap_grade = sb.grade, swap_room = sb.room, swap_subject = sb.subject where id = it;
  r := r || case when private.ss_busy(ta, d2, sb.period) = 'swap' then 'PASS' else 'FAIL (' || private.ss_busy(ta, d2, sb.period) || ')' end || ' A busy (swap) at (d2, p2)' || E'\n';
  r := r || case when private.ss_busy(tb, d2, sb.period) = '' then 'PASS' else 'FAIL (' || private.ss_busy(tb, d2, sb.period) || ')' end || ' B free at own moved class' || E'\n';
  r := r || case when private.ss_busy(tb, d, sl.period) <> '' then 'PASS' else 'FAIL' end || ' B busy at A''s period after the swap' || E'\n';
  -- a second item of the same leave cannot get A into (d2, p2) again
  insert into public.ss_subs (leave_id, day, period, grade, room, subject, orig_user) values (lv, d, sl.period, sl.grade, sl.room + 100, 'x', ta) returning id into it2;
  select count(*) into n from private.ss_swap_options(it2) o where o.swap_day = d2 and o.swap_period = sb.period;
  r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' A not offered (d2, p2) twice' || E'\n';
  delete from public.ss_subs where id = it2;
  update public.ss_subs set kind = null, status = 'waiting', sub_user = null, swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null where id = it;

  select count(*) into n from private.ss_rank2(it) k where k.user_id = ta;
  r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' rank never lists the leave teacher' || E'\n';
  select bool_and(ord_ok) into ok from (
    select (lag(k.busy = '') over () is null or lag(k.busy = '') over () >= (k.busy = '')) ord_ok from private.ss_rank2(it) k) z;
  r := r || case when ok then 'PASS' else 'FAIL' end || ' rank: free teachers first' || E'\n';
  select (k.same_dept or not exists (select 1 from private.ss_rank2(it) k2 where k2.busy = '' and k2.same_dept)) into ok
    from private.ss_rank2(it) k limit 1;
  r := r || case when coalesce(ok, true) then 'PASS' else 'FAIL' end || ' rank: same กลุ่มสาระ first when one is free' || E'\n';
  r := r || case when private.ss_run(array[1,2,3,5]) = 3 and private.ss_run(array[]::int[]) = 0 then 'PASS' else 'FAIL' end || ' run length' || E'\n';
  j := private.ss_reasons(it);
  r := r || case when j ? 'same' and j ? 'other' and j ? 'swap' and (j->'swap'->>'options')::int >= 1 then 'PASS' else 'FAIL ' || j::text end || ' reasons' || E'\n';

  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'private' and p.proname in ('ss_busy','ss_rank2','ss_swap_options','ss_reasons','ss_run','ss_day_periods','ss_form_read')
      and (has_function_privilege('anon', p.oid, 'execute') or not ('search_path=""' = any(p.proconfig)) or not p.prosecdef);
  r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' helpers definer, search_path, no anon' || E'\n';
  select count(*) into n from pg_class t join pg_namespace s on s.oid = t.relnamespace
    where s.nspname = 'public' and t.relname in ('ss_settings','ss_heads','ss_signs')
      and t.relrowsecurity and exists (select 1 from pg_trigger g where g.tgrelid = t.oid and g.tgname = 'zz_readonly_guard')
      and not has_table_privilege('anon', t.oid, 'select') and not has_table_privilege('authenticated', t.oid, 'insert');
  r := r || case when n = 3 then 'PASS' else 'FAIL' end || ' new tables: RLS, guard, select only' || E'\n';
  raise exception 'ROLLED BACK%', E'\n' || r;
end $$;

-- Block 2 (Task 2): choose / lock / auto, run as real accounts.
do $$
declare r text := ''; ar uuid; tch uuid; ta uuid; sl record; c record; wk date; d date; lv uuid; it uuid; it2 uuid; busy uuid; o record; o2 record;
  n int; before jsonb; j jsonb; today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  select * into c from private.ss_term();
  wk := date_trunc('week', today + 7)::date;
  select id into ar from public.profiles where (app_access->>'acad_admin')::boolean and role not in ('pending','parent','security','executive') limit 1;
  -- A = a confirmed teacher who has 2+ classes in one room that week, so two items exist
  select s.*, n.user_id u into sl from public.tt_slots s join public.tt_teachers n on n.year = s.year and n.term = s.term and n.name = s.teacher and n.confirmed and n.user_id is not null
    where s.year = c.y and s.term = c.t and s.kind = 'class' and s.day between 1 and 5 and n.user_id <> ar
      and cardinality(private.ss_day_periods(n.user_id, wk + s.day - 1)) >= 2
    order by s.grade, s.room, s.day, s.period limit 1;
  ta := sl.u; d := wk + sl.day - 1;
  select p.id into tch from public.profiles p where p.role = 'teacher' and p.id <> ta and coalesce((p.app_access->>'acad_admin')::boolean, false) = false
    and not exists (select 1 from public.ss_roles x where x.user_id = p.id) limit 1;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', ar, 'role', 'authenticated')::text, true);
  lv := (public.ss_leave_save(jsonb_build_object('user_id', ta, 'from_date', d, 'to_date', d, 'subject_kind', 'personal', 'form', true, 'ways', '["sub","swap"]'::jsonb))->>'id')::uuid;
  select count(*) into n from public.ss_subs where leave_id = lv and status = 'waiting';
  r := r || case when n >= 2 and (select form and kind = 'personal' from public.ss_leaves where id = lv) then 'PASS' else 'FAIL ' || n end || ' new-flow leave makes waiting items' || E'\n';
  select id into it from public.ss_subs where leave_id = lv order by period limit 1;
  select id into it2 from public.ss_subs where leave_id = lv and id <> it order by period limit 1;

  -- a teacher who is busy (has a class) at that period
  select (e->>'user_id')::uuid into busy from jsonb_array_elements(public.ss_choices(it)->'sub') e where e->>'busy' = 'class' limit 1;
  begin perform public.ss_choose(it, jsonb_build_object('kind', 'sub', 'user', busy)); r := r || 'FAIL busy teacher chosen' || E'\n';
  exception when others then r := r || case when sqlerrm like '%ติด%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' busy teacher refused' || E'\n'; end;
  begin perform public.ss_choose(it, jsonb_build_object('kind', 'none', 'note', 'ab')); r := r || 'FAIL 2-char note' || E'\n';
  exception when others then r := r || case when sqlerrm like '%3–200%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' none needs a 3–200 note' || E'\n'; end;
  begin perform public.ss_assign(it, null, 'เหตุผลทดสอบ'); r := r || 'FAIL old assign on a new-flow leave' || E'\n';
  exception when others then r := r || case when sqlerrm like '%หน้าจัดคาบ%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' old ss_assign refused on a new-flow leave' || E'\n'; end;

  -- swap, then the same slot for the second item must be refused
  j := public.ss_choices(it)->'swap'->0;
  if j is not null then
    perform public.ss_choose(it, jsonb_build_object('kind', 'swap', 'user', j->>'user_id', 'swap_day', j->>'swap_day', 'swap_period', j->>'swap_period'));
    r := r || case when (select kind = 'swap' and locked and status = 'assigned' from public.ss_subs where id = it) then 'PASS' else 'FAIL' end || ' swap chosen and locked' || E'\n';
    begin perform public.ss_choose(it2, jsonb_build_object('kind', 'swap', 'user', j->>'user_id', 'swap_day', j->>'swap_day', 'swap_period', j->>'swap_period'));
      r := r || 'FAIL same slot twice' || E'\n';
    exception when others then r := r || case when sqlerrm like '%แลกคาบ%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' same swap slot refused for a second item' || E'\n'; end;
  else r := r || 'SKIP no swap option' || E'\n'; end if;

  -- auto keeps the locked row byte for byte
  select to_jsonb(s) - 'at' into before from public.ss_subs s where id = it;
  j := public.ss_auto(lv, null, null);
  r := r || case when (select to_jsonb(s) - 'at' from public.ss_subs s where id = it) = before then 'PASS' else 'FAIL' end || ' auto leaves a locked row alone' || E'\n';
  r := r || case when jsonb_array_length(j->'items') >= 1 then 'PASS' else 'FAIL' end || ' auto decides the open rows' || E'\n';
  r := r || case when (select count(*) from public.acad_notices where tag like 'sub-%' and at > now() - interval '1 minute') = 0 then 'PASS' else 'FAIL' end || ' draft sends no notices' || E'\n';
  perform public.ss_lock(it, false);
  r := r || case when not (select locked from public.ss_subs where id = it) then 'PASS' else 'FAIL' end || ' unlock' || E'\n';
  j := public.ss_choices(it2);
  r := r || case when j ? 'sub' and j ? 'swap' and j ? 'reasons' then 'PASS' else 'FAIL' end || ' choices shape' || E'\n';
  r := r || case when (public.ss_list(d, d) -> 0) ? 'kind' and (public.ss_list(d, d) -> 0) ? 'locked' then 'PASS' else 'FAIL' end || ' ss_list carries kind / lock' || E'\n';

  perform set_config('request.jwt.claims', json_build_object('sub', tch, 'role', 'authenticated')::text, true);
  begin perform public.ss_choose(it, jsonb_build_object('kind', null)); r := r || 'FAIL teacher arranged' || E'\n';
  exception when others then r := r || case when sqlstate = '42501' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' non-arranger refused' || E'\n'; end;
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.proname in ('ss_choose','ss_lock','ss_auto','ss_choices')
      and (has_function_privilege('anon', p.oid, 'execute') or not ('search_path=""' = any(p.proconfig)) or not p.prosecdef);
  r := r || case when n = 0 then 'PASS' else 'FAIL ' || n end || ' RPCs definer, search_path, no anon' || E'\n';
  raise exception 'ROLLED BACK%', E'\n' || r;
end $$;

-- Block 3 (Task 3): publish, signing order and rights, edit after signing.
do $$
declare r text := ''; ar uuid; ta uuid; tch uuid; dp uuid; hd uuid; sl record; c record; wk date; d date; lv uuid; x record; it uuid; old_u uuid; new_u uuid;
  n int; j jsonb; p text; today date := (now() at time zone 'Asia/Bangkok')::date; v_dept text;
  procedure_as text; rv int;
begin
  select * into c from private.ss_term(); wk := date_trunc('week', today + 7)::date;
  select id into ar from public.profiles where (app_access->>'acad_admin')::boolean and role not in ('pending','parent','security','executive') limit 1;
  select s.*, n.user_id u into sl from public.tt_slots s join public.tt_teachers n on n.year = s.year and n.term = s.term and n.name = s.teacher and n.confirmed and n.user_id is not null
    where s.year = c.y and s.term = c.t and s.kind = 'class' and s.day between 1 and 5 and n.user_id <> ar order by s.grade, s.room, s.day, s.period limit 1;
  ta := sl.u; d := wk + sl.day - 1;
  select p2.id into tch from public.profiles p2 where p2.role = 'teacher' and p2.id <> ta and coalesce((p2.app_access->>'acad_admin')::boolean, false) = false
    and not exists (select 1 from public.ss_roles z where z.user_id = p2.id) order by p2.id limit 1;
  select p2.id into dp from public.profiles p2 where p2.role = 'teacher' and p2.id not in (ta, tch) and coalesce((p2.app_access->>'acad_admin')::boolean, false) = false order by p2.id limit 1;
  select p2.id into hd from public.profiles p2 where p2.role = 'teacher' and p2.id not in (ta, tch, dp) and coalesce((p2.app_access->>'acad_admin')::boolean, false) = false order by p2.id limit 1;
  select dept into v_dept from public.ss_people where user_id = ta;
  if v_dept is null then v_dept := 'ทดสอบ'; insert into public.ss_people (user_id, dept) values (ta, v_dept) on conflict (user_id) do update set dept = excluded.dept; end if;
  delete from public.ss_heads where dept = v_dept; insert into public.ss_heads (dept, user_id) values (v_dept, hd);
  update public.ss_settings set deputy_user = dp where id = 1;

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', ar, 'role', 'authenticated')::text, true);
  lv := (public.ss_leave_save(jsonb_build_object('user_id', ta, 'from_date', d, 'to_date', d, 'subject_kind', 'personal', 'form', true))->>'id')::uuid;
  begin perform public.ss_publish(lv); r := r || 'FAIL published with waiting rows' || E'\n';
  exception when others then r := r || case when sqlerrm like '%รอจัด%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' publish refused while rows wait' || E'\n'; end;
  perform public.ss_auto(lv);
  for x in select id from public.ss_subs where leave_id = lv and status = 'waiting' loop
    perform public.ss_choose(x.id, jsonb_build_object('kind', 'none', 'note', 'ให้ทำใบงาน')); end loop;
  perform public.ss_publish(lv);
  r := r || case when (select flow from public.ss_leaves where id = lv) = 'published' then 'PASS' else 'FAIL' end || ' published' || E'\n';
  select rev into rv from public.ss_leaves where id = lv;
  perform set_config('role', 'postgres', true);
  select count(*) into n from public.acad_notices where tag = 'sub-sign' and at > now() - interval '1 minute' and user_id = ta;
  r := r || case when n = 1 then 'PASS' else 'FAIL ' || n end || ' requester told to sign' || E'\n';
  perform set_config('role', 'authenticated', true);

  -- outsider / out of turn
  perform set_config('request.jwt.claims', json_build_object('sub', tch, 'role', 'authenticated')::text, true);
  begin perform public.ss_form(lv); r := r || 'FAIL outsider read the form' || E'\n';
  exception when others then r := r || case when sqlstate = '42501' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' outsider cannot read the form' || E'\n'; end;
  begin insert into storage.objects (bucket_id, name, owner) values ('ss-signs', lv || '/requester-abcdef.jpg', tch); r := r || 'FAIL outsider uploaded' || E'\n';
  exception when others then r := r || 'PASS outsider cannot upload a signature' || E'\n'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', hd, 'role', 'authenticated')::text, true);
  begin insert into storage.objects (bucket_id, name, owner) values ('ss-signs', lv || '/head-abcdef.jpg', hd); r := r || 'FAIL head uploaded before the requester signed' || E'\n';
  exception when others then r := r || 'PASS head cannot upload before the requester' || E'\n'; end;

  -- requester: someone else's file refused, own file ok
  perform set_config('role', 'postgres', true);
  insert into storage.objects (bucket_id, name, owner) values ('ss-signs', lv || '/requester-zzzzzz.jpg', ar);
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', ta, 'role', 'authenticated')::text, true);
  begin perform public.ss_sign(lv, 'requester', null, null, null, lv || '/requester-zzzzzz.jpg', rv); r := r || 'FAIL signed with another person''s file' || E'\n';
  exception when others then r := r || case when sqlerrm like '%ลายมือชื่อ%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' another person''s file refused' || E'\n'; end;
  insert into storage.objects (bucket_id, name, owner) values ('ss-signs', lv || '/requester-aaaaaa.jpg', ta);
  perform public.ss_sign(lv, 'requester', null, null, null, lv || '/requester-aaaaaa.jpg', rv);
  r := r || case when exists (select 1 from public.ss_signs where leave_id = lv and role = 'requester') then 'PASS' else 'FAIL' end || ' requester signed' || E'\n';

  -- every row signer
  for x in select id, sub_user from public.ss_subs where leave_id = lv and status = 'assigned' loop
    perform set_config('request.jwt.claims', json_build_object('sub', x.sub_user, 'role', 'authenticated')::text, true);
    p := lv || '/' || x.id || '-bbbbbb.jpg';
    insert into storage.objects (bucket_id, name, owner) values ('ss-signs', p, x.sub_user);
    perform public.ss_sign(lv, 'row', x.id, null, null, p, rv);
  end loop;
  r := r || case when not exists (select 1 from public.ss_subs where leave_id = lv and status = 'assigned' and signed_at is null) then 'PASS' else 'FAIL' end || ' every row signed by its teacher' || E'\n';

  perform set_config('request.jwt.claims', json_build_object('sub', dp, 'role', 'authenticated')::text, true);
  begin perform public.ss_sign(lv, 'deputy', null, 'allow', null, lv || '/deputy-cccccc.jpg', rv); r := r || 'FAIL deputy before head' || E'\n';
  exception when others then r := r || case when sqlstate = '42501' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' deputy waits for the head' || E'\n'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', hd, 'role', 'authenticated')::text, true);
  insert into storage.objects (bucket_id, name, owner) values ('ss-signs', lv || '/head-dddddd.jpg', hd);
  begin perform public.ss_sign(lv, 'head', null, 'other', '', lv || '/head-dddddd.jpg', rv); r := r || 'FAIL other without text' || E'\n';
  exception when others then r := r || case when sqlerrm like '%ระบุ%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' "other" needs text' || E'\n'; end;
  perform public.ss_sign(lv, 'head', null, 'allow', null, lv || '/head-dddddd.jpg', rv);
  perform set_config('request.jwt.claims', json_build_object('sub', ta, 'role', 'authenticated')::text, true);
  begin perform public.ss_sign(lv, 'deputy', null, 'allow', null, lv || '/requester-aaaaaa.jpg', rv); r := r || 'FAIL wrong deputy' || E'\n';
  exception when others then r := r || case when sqlstate = '42501' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' only the deputy account signs as deputy' || E'\n'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', dp, 'role', 'authenticated')::text, true);
  insert into storage.objects (bucket_id, name, owner) values ('ss-signs', lv || '/deputy-eeeeee.jpg', dp);
  perform public.ss_sign(lv, 'deputy', null, 'allow', null, lv || '/deputy-eeeeee.jpg', rv);
  perform set_config('role', 'postgres', true);   -- ss_leaves RLS hides the leave from the deputy
  r := r || case when (select flow from public.ss_leaves where id = lv) = 'signed' then 'PASS' else 'FAIL' end || ' all signed -> flow signed' || E'\n';
  perform set_config('role', 'authenticated', true);
  j := public.ss_form(lv);
  r := r || case when j ? 'leave' and j ? 'items' and j ? 'signs' and jsonb_array_length(j->'signs') = 3 then 'PASS' else 'FAIL' end || ' deputy reads the form' || E'\n';

  -- edit after signing: new teacher on a signed row
  perform set_config('request.jwt.claims', json_build_object('sub', ar, 'role', 'authenticated')::text, true);
  select s.id, s.sub_user into it, old_u from public.ss_subs s where s.leave_id = lv and s.status = 'assigned' and s.kind = 'sub' limit 1;
  if it is not null then
    select (e->>'user_id')::uuid into new_u from jsonb_array_elements(public.ss_choices(it)->'sub') e
      where e->>'busy' = '' and (e->>'user_id')::uuid <> old_u limit 1;
    perform public.ss_choose(it, jsonb_build_object('kind', 'sub', 'user', new_u));
    r := r || case when (select signed_at is null and sign_path is null from public.ss_subs where id = it) then 'PASS' else 'FAIL' end || ' changed row needs a new signature' || E'\n';
    r := r || case when (select array_agg(role order by role) from public.ss_signs where leave_id = lv) = array['requester'] then 'PASS' else 'FAIL' end || ' head + deputy cleared, requester kept' || E'\n';
    r := r || case when (select flow from public.ss_leaves where id = lv) = 'published' then 'PASS' else 'FAIL' end || ' flow back to published' || E'\n';
    perform set_config('role', 'postgres', true);
    r := r || case when exists (select 1 from public.acad_notices where user_id = old_u and tag = 'sub-removed' and at > now() - interval '1 minute') then 'PASS' else 'FAIL' end || ' old teacher told' || E'\n';
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', new_u, 'role', 'authenticated')::text, true);
    r := r || case when public.ss_sign_todo() @> jsonb_build_array(jsonb_build_object('role', 'row', 'item_id', it)) then 'PASS' else 'FAIL' end || ' new teacher sees the signature to do' || E'\n';
  else r := r || 'SKIP no assigned sub row' || E'\n'; end if;

  perform set_config('role', 'postgres', true);
  select count(*) into n from pg_proc p2 join pg_namespace s on s.oid = p2.pronamespace
    where s.nspname = 'public' and p2.proname in ('ss_publish','ss_sign','ss_form','ss_sign_todo','ss_heads_set','ss_settings_save')
      and (has_function_privilege('anon', p2.oid, 'execute') or not ('search_path=""' = any(p2.proconfig)) or not p2.prosecdef);
  r := r || case when n = 0 then 'PASS' else 'FAIL ' || n end || ' RPCs definer, search_path, no anon' || E'\n';
  r := r || case when (select not public from storage.buckets where id = 'ss-signs') then 'PASS' else 'FAIL' end || ' bucket private' || E'\n';
  raise exception 'ROLLED BACK%', E'\n' || r;
end $$;

-- Block 4 (fixes after the AI team review, 16 Dec 2026): partner on leave, swap undo, no-op keeps signatures,
-- stale revision, header edit re-signs, waiting row blocks "signed", form fields, covers per term, lock helper.
do $$
declare r text := ''; ar uuid; ta uuid; tb uuid; tc uuid; hd uuid; dp uuid; sl record; sb record; c record; wk date; d date; d2 date;
  lv uuid; lx uuid; it uuid; x record; rv int; n int; j jsonb; p text; today date := (now() at time zone 'Asia/Bangkok')::date; v_dept text; ts date; u uuid; k1 int;
begin
  select * into c from private.ss_term(); wk := date_trunc('week', today + 7)::date;
  select id into ar from public.profiles where (app_access->>'acad_admin')::boolean and role not in ('pending','parent','security','executive') limit 1;
  select s.*, n.user_id u into sl from public.tt_slots s join public.tt_teachers n on n.year = s.year and n.term = s.term and n.name = s.teacher and n.confirmed and n.user_id is not null
    where s.year = c.y and s.term = c.t and s.kind = 'class' and s.day between 1 and 5 and n.user_id <> ar
      and exists (select 1 from public.tt_slots s2 join public.tt_teachers n2 on n2.year = s2.year and n2.term = s2.term and n2.name = s2.teacher and n2.confirmed and n2.user_id is not null and n2.user_id not in (n.user_id, ar)
        where s2.year = s.year and s2.term = s.term and s2.kind = 'class' and s2.grade = s.grade and s2.room = s.room and s2.day between 1 and 5 and s2.day <> s.day
          and private.ss_busy(n2.user_id, wk + s.day - 1, s.period) = '' and private.ss_busy(n.user_id, wk + s2.day - 1, s2.period) = '')
    order by s.grade, s.room, s.day, s.period limit 1;
  if sl is null then raise exception 'ROLLED BACK · SKIP no A/B pair in the timetable'; end if;
  ta := sl.u; d := wk + sl.day - 1;
  select s2.*, n2.user_id u into sb from public.tt_slots s2 join public.tt_teachers n2 on n2.year = s2.year and n2.term = s2.term and n2.name = s2.teacher and n2.confirmed and n2.user_id is not null and n2.user_id not in (ta, ar)
    where s2.year = c.y and s2.term = c.t and s2.kind = 'class' and s2.grade = sl.grade and s2.room = sl.room and s2.day between 1 and 5 and s2.day <> sl.day
      and private.ss_busy(n2.user_id, d, sl.period) = '' and private.ss_busy(ta, wk + s2.day - 1, s2.period) = '' limit 1;
  tb := sb.u; d2 := wk + sb.day - 1;
  select p2.id into tc from public.profiles p2 where p2.role = 'teacher' and p2.id not in (ta, tb, ar) order by p2.id limit 1;
  select p2.id into dp from public.profiles p2 where p2.role = 'teacher' and p2.id not in (ta, tb, tc, ar) and coalesce((p2.app_access->>'acad_admin')::boolean, false) = false order by p2.id limit 1;
  select p2.id into hd from public.profiles p2 where p2.role = 'teacher' and p2.id not in (ta, tb, tc, dp, ar) and coalesce((p2.app_access->>'acad_admin')::boolean, false) = false order by p2.id limit 1;
  select dept into v_dept from public.ss_people where user_id = ta;
  if v_dept is null then v_dept := 'ทดสอบ'; insert into public.ss_people (user_id, dept) values (ta, v_dept) on conflict (user_id) do update set dept = excluded.dept; end if;
  delete from public.ss_heads where dept = v_dept; insert into public.ss_heads (dept, user_id) values (v_dept, hd);
  update public.ss_settings set deputy_user = dp where id = 1;

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', ar, 'role', 'authenticated')::text, true);
  lv := (public.ss_leave_save(jsonb_build_object('user_id', ta, 'from_date', d, 'to_date', d, 'subject_kind', 'personal', 'form', true))->>'id')::uuid;
  select id into it from public.ss_subs where leave_id = lv and period = sl.period and grade = sl.grade and room = sl.room;

  -- 2. B on leave at d2 is not offered
  perform set_config('role', 'postgres', true);
  insert into public.ss_leaves (user_id, kind, from_date, to_date, by_name) values (tb, 'personal', d2, d2, 'check') returning id into lx;
  select count(*) into n from private.ss_swap_options(it) o where o.user_id = tb and o.swap_day = d2;
  r := r || case when n = 0 then 'PASS' else 'FAIL ' || n end || ' partner on leave at the swap day not offered' || E'\n';
  delete from public.ss_leaves where id = lx;
  perform set_config('role', 'authenticated', true);
  perform public.ss_choose(it, jsonb_build_object('kind', 'swap', 'user', tb, 'swap_day', d2, 'swap_period', sb.period));
  r := r || case when (select kind = 'swap' and sub_user = tb from public.ss_subs where id = it) then 'PASS' else 'FAIL' end || ' swap chosen' || E'\n';

  -- 3. B took another cover at (d2, p2): the swap cannot be undone (row reset, leave cancel)
  perform set_config('role', 'postgres', true);
  insert into public.ss_leaves (user_id, kind, from_date, to_date, by_name) values (tc, 'personal', d2, d2, 'check') returning id into lx;
  insert into public.ss_subs (leave_id, day, period, grade, room, subject, orig_user, sub_user, status, kind)
    values (lx, d2, sb.period, 99, 99, 'x', tc, tb, 'assigned', 'sub');
  perform set_config('role', 'authenticated', true);
  begin perform public.ss_choose(it, '{}'::jsonb); r := r || 'FAIL swap reset while B covers (d2,p2)' || E'\n';
  exception when others then r := r || case when sqlerrm like 'ยกเลิกแลกคาบนี้ไม่ได้%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' swap reset refused when B covers its old slot' || E'\n'; end;
  begin perform public.ss_leave_cancel(lv); r := r || 'FAIL leave cancelled while B covers (d2,p2)' || E'\n';
  exception when others then r := r || case when sqlerrm like 'ยกเลิกแลกคาบนี้ไม่ได้%' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' leave cancel refused too' || E'\n'; end;
  perform set_config('role', 'postgres', true);
  delete from public.ss_subs where leave_id = lx; delete from public.ss_leaves where id = lx;
  perform set_config('role', 'authenticated', true);

  -- 4. arrange the rest, publish, then auto / same choice again change nothing
  perform public.ss_auto(lv);
  for x in select id from public.ss_subs where leave_id = lv and status = 'waiting' loop
    perform public.ss_choose(x.id, jsonb_build_object('kind', 'none', 'note', 'ให้ทำใบงาน')); end loop;
  perform public.ss_publish(lv);
  select rev into rv from public.ss_leaves where id = lv;
  perform public.ss_auto(lv);
  perform public.ss_choose(it, jsonb_build_object('kind', 'swap', 'user', tb, 'swap_day', d2, 'swap_period', sb.period));
  r := r || case when (select rev from public.ss_leaves where id = lv) = rv then 'PASS' else 'FAIL' end || ' auto / same choice again keep the revision (signatures)' || E'\n';

  -- 6. stale revision refused
  perform set_config('request.jwt.claims', json_build_object('sub', ta, 'role', 'authenticated')::text, true);
  insert into storage.objects (bucket_id, name, owner) values ('ss-signs', lv || '/requester-aaaaaa.jpg', ta);
  begin perform public.ss_sign(lv, 'requester', null, null, null, lv || '/requester-aaaaaa.jpg', rv - 1); r := r || 'FAIL signed an old revision' || E'\n';
  exception when others then r := r || case when sqlstate = 'PT409' then 'PASS' else 'FAIL (' || sqlerrm || ')' end || ' old revision refused' || E'\n'; end;
  perform public.ss_sign(lv, 'requester', null, null, null, lv || '/requester-aaaaaa.jpg', rv);

  -- 7. header edit after publishing: signatures asked again
  perform set_config('request.jwt.claims', json_build_object('sub', ar, 'role', 'authenticated')::text, true);
  perform public.ss_leave_save(jsonb_build_object('id', lv, 'from_date', d, 'to_date', d, 'subject_kind', 'personal', 'order_no', '99/2569'));
  perform set_config('role', 'postgres', true);
  r := r || case when not exists (select 1 from public.ss_signs where leave_id = lv) and (select rev from public.ss_leaves where id = lv) = rv + 1
    then 'PASS' else 'FAIL' end || ' header edit clears the signatures, new revision' || E'\n';
  select rev into rv from public.ss_leaves where id = lv;
  perform set_config('role', 'authenticated', true);

  -- 5. everyone signs but one row is waiting again: not "signed"
  perform set_config('request.jwt.claims', json_build_object('sub', ta, 'role', 'authenticated')::text, true);
  insert into storage.objects (bucket_id, name, owner) values ('ss-signs', lv || '/requester-bbbbbb.jpg', ta);
  perform public.ss_sign(lv, 'requester', null, null, null, lv || '/requester-bbbbbb.jpg', rv);
  for x in select id, sub_user from public.ss_subs where leave_id = lv and status = 'assigned' loop
    perform set_config('request.jwt.claims', json_build_object('sub', x.sub_user, 'role', 'authenticated')::text, true);
    p := lv || '/' || x.id || '-cccccc.jpg';
    insert into storage.objects (bucket_id, name, owner) values ('ss-signs', p, x.sub_user);
    perform public.ss_sign(lv, 'row', x.id, null, null, p, rv);
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', hd, 'role', 'authenticated')::text, true);
  insert into storage.objects (bucket_id, name, owner) values ('ss-signs', lv || '/head-dddddd.jpg', hd);
  perform public.ss_sign(lv, 'head', null, 'allow', null, lv || '/head-dddddd.jpg', rv);
  perform set_config('role', 'postgres', true);
  update public.ss_subs set status = 'waiting' where id = (select id from public.ss_subs where leave_id = lv and status <> 'cancelled' order by period limit 1);
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', dp, 'role', 'authenticated')::text, true);
  insert into storage.objects (bucket_id, name, owner) values ('ss-signs', lv || '/deputy-eeeeee.jpg', dp);
  perform public.ss_sign(lv, 'deputy', null, 'allow', null, lv || '/deputy-eeeeee.jpg', rv);
  perform set_config('role', 'postgres', true);
  r := r || case when (select flow from public.ss_leaves where id = lv) <> 'signed' then 'PASS' else 'FAIL' end || ' a waiting row keeps the form from "signed"' || E'\n';

  -- 8. the form sends only its own fields
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', ar, 'role', 'authenticated')::text, true);
  j := public.ss_form(lv) -> 'leave';
  r := r || case when j ? 'rev' and j ? 'order_no' and not (j ? 'note') and not (j ? 'by_name') and not (j ? 'by_user') then 'PASS' else 'FAIL' end || ' form leaves out note / by_*' || E'\n';

  -- 9. covers before the term start are not counted
  perform set_config('role', 'postgres', true);
  ts := private.ss_term_start();
  select k.user_id, k.subs_term into u, k1 from private.ss_rank2(it) k limit 1;
  insert into public.ss_leaves (user_id, kind, from_date, to_date, by_name) values (tc, 'personal', ts - 10, ts - 10, 'check') returning id into lx;
  insert into public.ss_subs (leave_id, day, period, grade, room, subject, orig_user, sub_user, status, kind) values (lx, ts - 10, 1, 98, 98, 'x', tc, u, 'assigned', 'sub');
  r := r || case when (select k.subs_term from private.ss_rank2(it) k where k.user_id = u) = k1 then 'PASS' else 'FAIL' end || ' covers before the term start not counted' || E'\n';

  -- catalog
  select count(*) into n from pg_proc p2 join pg_namespace s on s.oid = p2.pronamespace
    where (s.nspname = 'public' and p2.proname in ('ss_choose','ss_auto','ss_publish','ss_leave_cancel','ss_leave_save','ss_sign','ss_form')
           and (has_function_privilege('anon', p2.oid, 'execute') or not ('search_path=""' = any(p2.proconfig)) or not p2.prosecdef))
       or (s.nspname = 'private' and p2.proname in ('ss_lock_teachers','ss_term_start','ss_swap_undo_err') and has_function_privilege('authenticated', p2.oid, 'execute'));
  r := r || case when n = 0 then 'PASS' else 'FAIL ' || n end || ' RPCs definer / search_path / no anon, helpers closed' || E'\n';
  r := r || case when (select count(*) from pg_proc where proname = 'ss_sign') = 1 then 'PASS' else 'FAIL' end || ' old ss_sign gone' || E'\n';
  raise exception 'ROLLED BACK%', E'\n' || r;
end $$;

-- Block 5 (16 Dec 2026, owner: teachers arrange their own leave): 14 PASS rolled back via execute_sql.
-- A non-arranger teacher saves / auto / chooses / locks / publishes / cancels own form leave; cannot save for another,
-- cannot save an old-flow leave; another teacher cannot read choices, arrange, auto, edit or cancel it and lists only own leaves.
-- (Same body as the run recorded in CLAUDE.md; rerun by copying the block from the session log when needed.)
