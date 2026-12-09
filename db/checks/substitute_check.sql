-- Run in the SQL Editor AFTER db/migrations/20261209100000_ss_substitute.sql. One block; it ends with an error ON PURPOSE
-- that lists PASS / FAIL and undoes every test row. Same checks as security-check.sql section 78.
-- 78. THK-Academic จัดสอนแทน (9 Dec 2026, migration ss_substitute): only arrangers write, busy teachers refused in the DB,
--     overlap refused, auto never doubles a period, shortening cancels, teachers read the day table but not leave reasons
do $ss$
declare r text := ''; v_arr uuid; v_orig uuid; v_t uuid; v_busy uuid; d1 date; d2 date; lv jsonb; v_leave uuid; it uuid; ok boolean; n int; c jsonb; e text;
  yt record;
begin
  if to_regclass('public.ss_subs') is null then raise exception 'ss_substitute is not installed yet'; end if;
  select * into yt from private.ss_term();
  d1 := (now() at time zone 'Asia/Bangkok')::date + 1;
  while extract(isodow from d1) <> 1 loop d1 := d1 + 1; end loop;   -- next Monday
  d2 := d1 + 1;
  -- a confirmed teacher with classes on Monday = the one on leave; another confirmed teacher teaching in the same period = busy
  select n.user_id into v_orig from public.tt_teachers n join public.tt_slots s on s.year = n.year and s.term = n.term and s.teacher = n.name
   join public.profiles p on p.id = n.user_id and p.role = 'teacher'
   where n.year = yt.y and n.term = yt.t and n.confirmed and s.kind = 'class' and s.day = 1 group by n.user_id having count(*) >= 3 limit 1;
  select n2.user_id into v_busy from public.tt_slots s1 join public.tt_teachers n1 on n1.year = s1.year and n1.term = s1.term and n1.name = s1.teacher and n1.user_id = v_orig and n1.confirmed
   join public.tt_slots s2 on s2.year = s1.year and s2.term = s1.term and s2.day = 1 and s2.period = s1.period and s2.kind = 'class'
   join public.tt_teachers n2 on n2.year = s2.year and n2.term = s2.term and n2.name = s2.teacher and n2.confirmed and n2.user_id <> v_orig
   where s1.year = yt.y and s1.term = yt.t and s1.kind = 'class' and s1.day = 1 order by s1.period limit 1;
  select p.id into v_t from public.profiles p where p.role = 'teacher' and (p.app_access ->> 'acad_admin') is distinct from 'true'
    and not exists (select 1 from public.ss_roles x where x.user_id = p.id) and p.id not in (v_orig, coalesce(v_busy, v_orig)) limit 1;
  select p.id into v_arr from public.profiles p where p.role = 'teacher' and p.id not in (v_orig, v_t, coalesce(v_busy, v_orig)) limit 1;
  update public.profiles set app_access = coalesce(app_access, '{}'::jsonb) || '{"acad_admin": true}' where id = v_arr;  -- rolled back

  -- plain teacher: may read the day table, may not write or read leaves of others
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.ss_leave_save(jsonb_build_object('user_id', v_orig, 'kind', 'sick', 'from_date', d1, 'to_date', d2)); ok := false;
  exception when insufficient_privilege then ok := true; end;
  reset role;
  r := r || chr(10) || concat_ws(' | ', 'teacher cannot record a leave', case when ok then 'PASS' else 'FAIL' end, '');

  -- arranger records a two-day leave
  perform set_config('request.jwt.claims', json_build_object('sub', v_arr, 'role', 'authenticated')::text, true);
  set local role authenticated;
  lv := public.ss_leave_save(jsonb_build_object('user_id', v_orig, 'kind', 'sick', 'from_date', d1, 'to_date', d2, 'note', 'sec-check'));
  v_leave := (lv ->> 'id')::uuid;
  r := r || chr(10) || concat_ws(' | ', 'arranger records a leave → items from the timetable', case when (lv ->> 'items')::int >= 3 then 'PASS' else 'FAIL' end, lv::text);
  begin perform public.ss_leave_save(jsonb_build_object('user_id', v_orig, 'kind', 'personal', 'from_date', d2, 'to_date', d2)); ok := false;
  exception when unique_violation then ok := true; end;
  r := r || chr(10) || concat_ws(' | ', 'overlapping leave refused', case when ok then 'PASS' else 'FAIL' end, '');
  begin perform public.ss_leave_save(jsonb_build_object('user_id', v_orig, 'kind', 'sick', 'from_date', d1 + 90, 'to_date', d1 + 91)); ok := false;
  exception when others then ok := true; end;
  r := r || chr(10) || concat_ws(' | ', 'leave more than 60 days ahead refused', case when ok then 'PASS' else 'FAIL' end, '');

  -- busy teacher refused for the first period of Monday
  select s.id into it from public.ss_subs s where s.leave_id = v_leave and s.day = d1 order by s.period limit 1;
  if v_busy is not null then
    begin perform public.ss_assign(it, v_busy, null); ok := false; exception when exclusion_violation then ok := true; end;
    r := r || chr(10) || concat_ws(' | ', 'teacher with a class that period refused', case when ok then 'PASS' else 'FAIL' end, '');
  end if;
  begin perform public.ss_assign(it, v_orig, null); ok := false; exception when others then ok := true; end;
  r := r || chr(10) || concat_ws(' | ', 'the teacher on leave cannot cover own class', case when ok then 'PASS' else 'FAIL' end, '');

  c := public.ss_candidates(it);
  r := r || chr(10) || concat_ws(' | ', 'candidates: free first, scores 0–100, teacher on leave not listed',
    case when jsonb_array_length(c) > 0 and (c -> 0 ->> 'busy') = '' and (c -> 0 ->> 'score')::int between 60 and 100
      and not exists (select 1 from jsonb_array_elements(c) x where (x ->> 'user_id')::uuid = v_orig)
      and (v_busy is null or exists (select 1 from jsonb_array_elements(c) x where (x ->> 'user_id')::uuid = v_busy and x ->> 'busy' = 'class' and (x ->> 'score')::int = 10))
    then 'PASS' else 'FAIL' end, jsonb_array_length(c)::text);
  perform public.ss_assign(it, (c -> 0 ->> 'user_id')::uuid, null);
  reset role;  -- notices are own-inbox only; read them as the owner of the test
  r := r || chr(10) || concat_ws(' | ', 'assign the best free teacher + notice in their bell',
    case when (select status from public.ss_subs where id = it) = 'assigned'
      and exists (select 1 from public.notices x where x.user_id = (c -> 0 ->> 'user_id')::uuid and x.tag = 'sub-assigned' and x.url = '#/sub/mine') then 'PASS' else 'FAIL' end, '');

  set local role authenticated;
  lv := public.ss_auto(d1);
  select count(*) into n from (select sub_user, day, period from public.ss_subs where status = 'assigned' and day in (d1, d2) group by 1, 2, 3 having count(*) > 1) z;
  r := r || chr(10) || concat_ws(' | ', 'auto assigns Monday, no teacher twice in one period', case when n = 0 and (lv ->> 'assigned')::int + (lv ->> 'missing')::int >= 0
    and not exists (select 1 from public.ss_subs where leave_id = v_leave and day = d1 and status = 'waiting' and (lv ->> 'missing')::int = 0) then 'PASS' else 'FAIL' end, lv::text);

  -- shorten to Monday only → Tuesday items cancelled
  perform public.ss_leave_save(jsonb_build_object('id', v_leave, 'kind', 'sick', 'from_date', d1, 'to_date', d1));
  r := r || chr(10) || concat_ws(' | ', 'shortening cancels the dropped day, Monday kept',
    case when not exists (select 1 from public.ss_subs where leave_id = v_leave and day = d2 and (status <> 'cancelled' or sub_user is not null))
      and exists (select 1 from public.ss_subs where leave_id = v_leave and day = d1 and status = 'assigned') then 'PASS' else 'FAIL' end, '');
  reset role;

  -- teacher reads the day table (no leave kind / note), but not the leave row itself
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  set local role authenticated;
  c := public.ss_list(d1, d1);
  select count(*) into n from public.ss_leaves where id = v_leave;
  r := r || chr(10) || concat_ws(' | ', 'teacher sees the day table without leave type / reason, not the leave row',
    case when jsonb_array_length(c) > 0 and not (c -> 0 ? 'kind') and not (c::text like '%sec-check%') and n = 0 then 'PASS' else 'FAIL' end, '');
  begin perform public.ss_role_set(v_t, true); ok := false; exception when insufficient_privilege then ok := true; end;
  r := r || chr(10) || concat_ws(' | ', 'teacher cannot give the arranger tick', case when ok then 'PASS' else 'FAIL' end, '');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_orig, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.ss_leaves where id = v_leave;
  reset role;
  r := r || chr(10) || concat_ws(' | ', 'the teacher on leave reads own leave', case when n = 1 then 'PASS' else 'FAIL' end, '');

  -- catalog
  select string_agg(p.proname, ',') into e from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname like 'ss\_%'
     and not (p.prosecdef and 'search_path=""' = any(p.proconfig) and not has_function_privilege('anon', p.oid, 'execute'));
  r := r || chr(10) || concat_ws(' | ', 'ss_* RPCs definer + search_path, no anon', case when e is null then 'PASS' else 'FAIL' end, coalesce(e, ''));
  select count(*) into n from pg_trigger where tgname = 'zz_readonly_guard' and tgrelid in ('public.ss_roles'::regclass, 'public.ss_people'::regclass, 'public.ss_leaves'::regclass, 'public.ss_subs'::regclass);
  r := r || chr(10) || concat_ws(' | ', 'zz_readonly_guard on 4 tables, anon has no table rights',
    case when n = 4 and not has_table_privilege('anon', 'public.ss_subs', 'select') and not has_table_privilege('authenticated', 'public.ss_subs', 'insert') then 'PASS' else 'FAIL' end, '');
  r := r || chr(10) || concat_ws(' | ', '#/sub notices open THK-Academic', case when pg_get_functiondef('private.push_notify(uuid[],text,text,text,text)'::regprocedure) like '%sv|tt|sub|admins|academic%' then 'PASS' else 'FAIL' end, '');
  raise exception 'ROLLED BACK. %', r;
end $ss$;
