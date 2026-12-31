-- นิเทศภายใน (owner, 31 Dec 2026): the menu's new name in every notice, and a request = supervisor + date + period 1–9 + room.
-- The subject, class and times come from the timetable; a teacher without a matched timetable may send a room only.
alter table public.ns_requests alter column grade drop not null, alter column room drop not null;
alter table public.ns_requests drop constraint ns_requests_course_check, add constraint ns_requests_course_check check (length(course) <= 150);
alter table public.ns_requests add constraint ns_requests_where_check check ((grade is null) = (room is null) and (grade is not null or place is not null));

do $m$ declare s text; r record; begin
  for r in select * from (values
    ('public.ns_request_save(jsonb)', $a$declare me uuid := auth.uid();$a$, $b$declare v_s time := nullif(p->>'starts', '')::time; v_e time := nullif(p->>'ends', '')::time; v_g int; v_r int; me uuid := auth.uid();$b$),
    ('public.ns_request_save(jsonb)', $a$  if btrim(coalesce(p->>'course', '')) = '' or coalesce(p->>'grade', '') !~ '^[1-6]$' or coalesce(p->>'room', '') !~ '^[1-9][0-9]?$' then raise exception 'ใส่รายวิชา ชั้น และห้อง' using errcode = '22023'; end if;$a$,
      $b$  if coalesce(p->>'period', '') <> '' then
    if p->>'period' !~ '^[1-9]$' then raise exception 'เลือกคาบ 1–9' using errcode = '22023'; end if;
    select x.starts, x.ends into v_s, v_e from public.tt_periods x where x.period = (p->>'period')::int
      order by (x.year || '/' || x.term) = split_part(p->>'term', '/', 2) || '/' || split_part(p->>'term', '/', 1) desc, x.year desc, x.term desc limit 1;
  end if;
  if coalesce(p->>'grade', '') ~ '^[1-6]$' and coalesce(p->>'room', '') ~ '^[1-9][0-9]?$' then v_g := (p->>'grade')::int; v_r := (p->>'room')::int;
  elsif btrim(coalesce(p->>'place', '')) = '' then raise exception 'ใส่ห้องที่จะรับการนิเทศ' using errcode = '22023'; end if;$b$),
    ('public.ns_request_save(jsonb)', $a$nullif(p->>'day', '')::date, nullif(p->>'starts', '')::time, nullif(p->>'ends', '')::time);$a$, $b$nullif(p->>'day', '')::date, v_s, v_e);$b$),
    ('public.ns_request_save(jsonb)', $a$left(btrim(p->>'course'), 150), (p->>'grade')::int, (p->>'room')::int,$a$, $b$left(btrim(coalesce(p->>'course', '')), 150), v_g, v_r,$b$),
    ('public.ns_request_save(jsonb)', $a$(p->>'day')::date, (p->>'starts')::time, (p->>'ends')::time,$a$, $b$(p->>'day')::date, v_s, v_e,$b$),
    ('private.ns_remind(timestamptz)', $a$' · ม.' || r.grade || '/' || r.room || coalesce$a$, $b$coalesce(' · ม.' || r.grade || '/' || r.room, '') || coalesce$b$),
    ('public.ns_plan(text)', $a$return jsonb_build_object($a$, $b$return jsonb_build_object(
    'periods', (select coalesce(jsonb_agg(jsonb_build_object('period', e.period, 'starts', e.starts, 'ends', e.ends) order by e.period), '[]') from public.tt_periods e where e.period between 1 and 9
        and (e.year, e.term) = (select y.year, y.term from public.tt_periods y order by (y.year || '/' || y.term) = split_part(p_term, '/', 2) || '/' || split_part(p_term, '/', 1) desc, y.year desc, y.term desc limit 1)),$b$),
    ('public.ns_request_act(uuid, text, timestamptz, jsonb)', $a$'คำขอรับการนิเทศถูกปฏิเสธ'$a$, $b$'ไม่ตอบรับคำขอรับการนิเทศ'$b$),
    ('public.ns_request_act(uuid, text, timestamptz, jsonb)', $a$'ใส่เหตุผลที่ปฏิเสธ'$a$, $b$'ใส่เหตุผลที่ไม่ตอบรับ'$b$),
    ('public.ns_request_act(uuid, text, timestamptz, jsonb)', $a$ให้กดปฏิเสธพร้อมเหตุผล$a$, $b$ให้กดไม่ตอบรับพร้อมเหตุผล$b$),
    ('public.ns_request_act(uuid, text, timestamptz, jsonb)', $a$นิเทศการจัดการเรียนรู้$a$, 'นิเทศภายใน'),
    ('public.ns_request_save(jsonb)', $a$นิเทศการจัดการเรียนรู้$a$, 'นิเทศภายใน'),
    ('public.ns_visit_save(jsonb)', $a$นิเทศการจัดการเรียนรู้$a$, 'นิเทศภายใน'),
    ('public.ns_visit_reopen(uuid, text)', $a$นิเทศการจัดการเรียนรู้$a$, 'นิเทศภายใน'),
    ('public.acad_menu_admin_set(text, uuid, boolean)', $a$นิเทศการจัดการเรียนรู้$a$, 'นิเทศภายใน')) t (f, a, b) loop
    s := replace(pg_get_functiondef(r.f::regprocedure), chr(13), '');
    if (length(s) - length(replace(s, r.a, ''))) / length(r.a) <> 1 then raise exception 'patch % : %', r.f, left(r.a, 60); end if;
    execute replace(s, r.a, r.b);
  end loop;
end $m$;
