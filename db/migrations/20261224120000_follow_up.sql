-- TK Follow Up to Success, part 1 (owner, 24 Dec 2026; design approved): teachers report students below the score criterion / short of class time, งานวัดผล opens the rounds.
-- Student scores: RLS on, no policy, no grant; everything goes through the fu_* functions (own reports; heads of the กลุ่มสาระ; menu admins fu; executives read)
create table public.fu_rounds (
  id uuid primary key default gen_random_uuid(),
  term text not null check (term ~ '^[12]/25[0-9]{2}$'),
  no int not null check (no between 1 and 9),
  ref_date date, due date,
  open_score boolean not null default false,
  open_time boolean not null default false,
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (term, no));
create table public.fu_criteria (
  round_id uuid not null references public.fu_rounds(id) on delete cascade,
  dept text not null check (length(dept) between 1 and 80),
  pre_pct numeric(5,2) check (pre_pct between 1 and 100),
  mid_pct numeric(5,2) check (mid_pct between 1 and 100),
  by_name text, at timestamptz not null default now(),
  primary key (round_id, dept));
create table public.fu_courses (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[ก-ฮA-Z]{1,3}[0-9]{5}$'),
  name text not null check (length(name) between 2 and 120),
  credit numeric(3,1) not null check (credit between 0.5 and 9),
  by_user uuid, by_name text, at timestamptz not null default now());
create table public.fu_rooms_add (
  term text not null, user_id uuid not null references auth.users(id) on delete cascade, room text not null check (room ~ '^[1-6]/[0-9]{1,2}$'),
  by_name text, at timestamptz not null default now(), primary key (term, user_id, room));
create index fu_rooms_add_user on public.fu_rooms_add (user_id);
create table public.fu_reports (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.fu_rounds(id),
  user_id uuid not null, name text not null, dept text,
  kind text not null check (kind in ('score', 'time')),
  course_id uuid not null references public.fu_courses(id), code text not null, course text not null, credit numeric(3,1) not null,
  rooms text[] not null check (cardinality(rooms) between 1 and 30),
  score_type text check (score_type in ('pre', 'mid', 'both')),
  pre_full numeric(6,2), pre_min numeric(6,2), mid_full numeric(6,2), mid_min numeric(6,2),
  total_periods int, done_periods int,
  none boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'sent', 'returned')),
  sent_at timestamptz, note text, updated_at timestamptz not null default now(),
  unique (round_id, user_id, kind, course_id));
create index fu_reports_user on public.fu_reports (user_id);
create index fu_reports_course on public.fu_reports (course_id);
create table public.fu_rows (
  report_id uuid not null references public.fu_reports(id) on delete cascade,
  student_id text not null, name text not null, grade int not null, room int not null, no int,
  pre numeric(6,2), mid numeric(6,2), absent int, cause text, fix text,
  primary key (report_id, student_id));
create index fu_rows_student on public.fu_rows (student_id);
do $do$ declare t text; d text; n text; begin
  foreach t in array array['fu_rounds', 'fu_criteria', 'fu_courses', 'fu_rooms_add', 'fu_reports', 'fu_rows'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('create trigger zz_readonly_guard before insert or update or delete on public.%I for each statement execute function private.readonly_guard()', t);
  end loop;
  alter table public.acad_menu_admins drop constraint acad_menu_admins_menu_check;
  alter table public.acad_menu_admins add constraint acad_menu_admins_menu_check check (menu = any (array['sv','lp','rs','tt','sub','ol','mx','news','ev','fu']));
  alter table public.acad_history drop constraint acad_history_menu_check;
  alter table public.acad_history add constraint acad_history_menu_check check (menu = any (array['sv','lp','tt','sub','admins','ol','home','news','cal','mx','rs','ev','fu']));
  d := replace(pg_get_functiondef('public.acad_menu_admin_set(text,uuid,boolean)'::regprocedure), chr(13), '');
  n := replace(d, 'when ''ev'' then ''ประเมินการจัดสอบ''', 'when ''ev'' then ''ประเมินการจัดสอบ'' when ''fu'' then ''TK Follow Up to Success''');
  if n = d then raise exception 'menu label'; end if; execute n;
  select replace(pg_get_functiondef(p.oid), chr(13), '') into d from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'private' and p.proname = 'push_notify';
  n := replace(d, '(sv|tt|sub|lp|rs|ev|admins|', '(sv|tt|sub|lp|rs|ev|fu|admins|');
  if n = d then raise exception 'push route'; end if; execute n;
end $do$;

create function private.fu_all() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.acad_menu('fu') or private.my_role() = 'executive', false) $$;
-- may the caller read reports of this กลุ่มสาระ
create function private.fu_reads(p_dept text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_staff(), false) and (private.fu_all() or exists (select 1 from public.ss_heads h where h.user_id = auth.uid() and h.dept = p_dept)) $$;
-- may the caller set criteria / rooms of this กลุ่มสาระ
create function private.fu_manages(p_dept text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_staff(), false) and (private.acad_menu('fu') or exists (select 1 from public.ss_heads h where h.user_id = auth.uid() and h.dept = p_dept)) $$;
-- who teaches which room this term: the timetable (confirmed names) + rooms added by hand
create function private.fu_teach(p_term text) returns table (user_id uuid, room text, added boolean) language sql stable security definer set search_path = '' as $$
  select t.user_id, s.grade || '/' || s.room, false from public.tt_teachers t join public.tt_slots s on s.year = t.year and s.term = t.term and s.teacher = t.name and s.kind = 'class'
   where t.confirmed and t.user_id is not null and t.term = split_part(p_term, '/', 1)::int and t.year = split_part(p_term, '/', 2)::int
  union select a.user_id, a.room, true from public.fu_rooms_add a where a.term = p_term $$;
create function private.fu_heads(p_dept text) returns text language sql stable security definer set search_path = '' as $$
  select string_agg(p.name, ' / ' order by p.name) from public.ss_heads h join public.profiles p on p.id = h.user_id where h.dept = p_dept and p.staff_status = 'active' $$;
create function private.fu_n(p jsonb, k text, p_max numeric) returns numeric language plpgsql immutable set search_path = '' as $$
declare v text := nullif(btrim(coalesce(p->>k, '')), '');
begin
  if v is null then return null; end if;
  if v !~ '^[0-9]{1,4}(\.[0-9]{1,2})?$' or v::numeric > p_max then raise exception 'ตัวเลขไม่ถูกต้อง: %', left(v, 20) using errcode = '22023'; end if;
  return v::numeric;
end $$;
create function private.fu_json(r public.fu_reports) returns jsonb language sql stable security definer set search_path = '' as $$
  select (to_jsonb(r) - 'user_id') || jsonb_build_object('mine', r.user_id = auth.uid(), 'n', (select count(*) from public.fu_rows w where w.report_id = r.id)) $$;

create function public.fu_home(p_round uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v public.fu_rounds; v_dept text;
begin
  if not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  select * into v from public.fu_rounds where id = p_round;
  if not found then select * into v from public.fu_rounds order by split_part(term, '/', 2) desc, split_part(term, '/', 1) desc, no desc limit 1; end if;
  select dept into v_dept from public.ss_people where user_id = auth.uid();
  return jsonb_build_object('rounds', (select coalesce(jsonb_agg(to_jsonb(x) order by split_part(x.term, '/', 2) desc, split_part(x.term, '/', 1) desc, x.no desc), '[]') from public.fu_rounds x),
    'round', v.id, 'dept', v_dept, 'head', private.fu_heads(v_dept),
    'heads', (select coalesce(jsonb_agg(h.dept), '[]') from public.ss_heads h where h.user_id = auth.uid()),
    'rooms', (select coalesce(jsonb_agg(distinct t.room), '[]') from private.fu_teach(v.term) t where t.user_id = auth.uid()),
    'criteria', (select coalesce(jsonb_agg(jsonb_build_object('dept', c.dept, 'pre_pct', c.pre_pct, 'mid_pct', c.mid_pct)), '[]') from public.fu_criteria c where c.round_id = v.id),
    'courses', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'credit', c.credit) order by c.code), '[]') from public.fu_courses c),
    'reports', (select coalesce(jsonb_agg(private.fu_json(r) order by r.kind, r.code), '[]') from public.fu_reports r where r.round_id = v.id and r.user_id = auth.uid()));
end $$;
-- names of the students in rooms the caller teaches: id, name, class, number only
create function public.fu_roster(p_round uuid, p_rooms text[]) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_term text;
begin
  if not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  select term into v_term from public.fu_rounds where id = p_round;
  if cardinality(p_rooms) not between 1 and 30 or exists (select 1 from unnest(p_rooms) x where x not in (select t.room from private.fu_teach(v_term) t where t.user_id = auth.uid())) then
    raise exception 'เลือกได้เฉพาะห้องที่คุณสอน' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.prefix || s.first_name || ' ' || s.last_name, 'grade', s.grade, 'room', s.room, 'no', s.no) order by s.grade, s.room, s.no nulls last, s.id), '[]')
    from public.students s where s.status = 'studying' and s.grade || '/' || s.room = any (p_rooms));
end $$;
create function public.fu_report(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.fu_reports;
begin
  select * into r from public.fu_reports where id = p_id;
  if not found or not coalesce(private.is_staff(), false) or not (r.user_id = auth.uid() or (r.status <> 'draft' and private.fu_reads(r.dept))) then raise exception 'ไม่พบรายงานนี้' using errcode = 'P0002'; end if;
  return private.fu_json(r) || jsonb_build_object('head', private.fu_heads(r.dept),
    'rows', (select coalesce(jsonb_agg(to_jsonb(w) - 'report_id' order by w.grade, w.room, w.no nulls last, w.student_id), '[]') from public.fu_rows w where w.report_id = r.id));
end $$;

create function public.fu_course_save(p_code text, p_name text, p_credit numeric) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_code text := upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g')); v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); c public.fu_courses;
begin
  if not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  if v_code !~ '^[ก-ฮA-Z]{1,3}[0-9]{5}$' then raise exception 'รหัสวิชาต้องเป็นตัวอักษรตามด้วยเลข 5 หลัก เช่น ค31102' using errcode = '22023'; end if;
  if length(v_name) not between 2 and 120 then raise exception 'ใส่ชื่อวิชา' using errcode = '22023'; end if;
  if p_credit is null or p_credit not between 0.5 and 9 or p_credit * 2 <> trunc(p_credit * 2) then raise exception 'หน่วยกิตต้องเป็น 0.5, 1.0, 1.5 …' using errcode = '22023'; end if;
  select * into c from public.fu_courses where code = v_code;
  if found then   -- known already: only a menu admin or its first writer corrects it
    if (c.name, c.credit) is distinct from (v_name, p_credit::numeric(3,1)) and (private.acad_menu('fu') or c.by_user = auth.uid()) then
      update public.fu_courses set name = v_name, credit = p_credit where id = c.id returning * into c;
      perform private.acad_log('fu', 'แก้รายวิชา', v_code || ' ' || v_name || ' · ' || p_credit);
    end if;
  else
    insert into public.fu_courses (code, name, credit, by_user, by_name) values (v_code, v_name, p_credit, auth.uid(), private.acad_name(auth.uid())) returning * into c;
    perform private.acad_log('fu', 'เพิ่มรายวิชา', v_code || ' ' || v_name || ' · ' || p_credit);
  end if;
  return jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'credit', c.credit);
end $$;

create function public.fu_report_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.fu_rounds; r public.fu_reports; c public.fu_courses; k public.fu_criteria; s public.students; x jsonb;
  v_id uuid := nullif(p->>'id', '')::uuid; v_kind text := p->>'kind'; v_send boolean := coalesce((p->>'send')::boolean, false); v_none boolean := coalesce((p->>'none')::boolean, false);
  v_rooms text[]; v_dept text; v_name text; v_type text; pf numeric; pm numeric; mf numeric; mm numeric; v_tot int; v_done int; a numeric; b numeric; z int; v_cause text; v_fix text; v_n int := 0;
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  if v_id is not null then
    select * into r from public.fu_reports where id = v_id and user_id = auth.uid() for update;
    if not found then raise exception 'ไม่พบรายงานนี้' using errcode = 'P0002'; end if;
    if r.status = 'sent' then raise exception 'ส่งรายงานแล้ว กด "ดึงกลับมาแก้" ก่อน' using errcode = '22023'; end if;
    if (p->>'seen')::timestamptz is distinct from r.updated_at then raise exception 'รายงานนี้ถูกแก้จากอีกหน้าต่างหรืออีกเครื่อง โหลดหน้าใหม่ก่อน' using errcode = 'PT409'; end if;
    v_kind := r.kind;
  end if;
  select * into v from public.fu_rounds where id = coalesce(r.round_id, nullif(p->>'round', '')::uuid) for share;
  if not found or v_kind is null or v_kind not in ('score', 'time') then raise exception 'ไม่พบรอบการติดตาม' using errcode = 'P0002'; end if;
  if not (case v_kind when 'score' then v.open_score else v.open_time end) then raise exception 'งานวัดผลปิดรับรายการนี้แล้ว' using errcode = '22023'; end if;
  select * into c from public.fu_courses where id = nullif(p->>'course', '')::uuid;
  if not found then raise exception 'เลือกรายวิชา' using errcode = '22023'; end if;
  v_rooms := array(select distinct e from jsonb_array_elements_text(case when jsonb_typeof(p->'rooms') = 'array' then p->'rooms' else '[]' end) e order by e);
  if cardinality(v_rooms) not between 1 and 30 then raise exception 'เลือกห้องที่สอนอย่างน้อย 1 ห้อง' using errcode = '22023'; end if;
  if exists (select 1 from unnest(v_rooms) e where e not in (select t.room from private.fu_teach(v.term) t where t.user_id = auth.uid())) then raise exception 'เลือกได้เฉพาะห้องที่คุณสอน' using errcode = '42501'; end if;
  select dept into v_dept from public.ss_people where user_id = auth.uid();
  v_name := private.acad_name(auth.uid());
  if v_kind = 'score' then
    v_type := p->>'score_type';
    if v_type is null or v_type not in ('pre', 'mid', 'both') then raise exception 'เลือกประเภทคะแนน' using errcode = '22023'; end if;
    select * into k from public.fu_criteria where round_id = v.id and dept = v_dept;
    if v_type <> 'mid' then pf := private.fu_n(p, 'pre_full', 500); pm := coalesce(round(pf * k.pre_pct / 100, 2), private.fu_n(p, 'pre_min', 500)); end if;
    if v_type <> 'pre' then mf := private.fu_n(p, 'mid_full', 500); mm := coalesce(round(mf * k.mid_pct / 100, 2), private.fu_n(p, 'mid_min', 500)); end if;
    if pm > pf or mm > mf then raise exception 'เกณฑ์ต้องไม่เกินคะแนนเต็ม' using errcode = '22023'; end if;
    if v_send and ((v_type <> 'mid' and (coalesce(pf, 0) = 0 or coalesce(pm, 0) = 0)) or (v_type <> 'pre' and (coalesce(mf, 0) = 0 or coalesce(mm, 0) = 0))) then raise exception 'ใส่คะแนนเต็มและเกณฑ์ให้ครบ' using errcode = '22023'; end if;
  else
    v_tot := private.fu_n(p, 'total_periods', 400); v_done := private.fu_n(p, 'done_periods', 400);
    if v_done > v_tot then raise exception 'คาบที่สอนถึงวันติดตามต้องไม่เกินคาบทั้งหมด' using errcode = '22023'; end if;
    if v_send and (coalesce(v_tot, 0) = 0 or coalesce(v_done, 0) = 0) then raise exception 'ใส่จำนวนคาบให้ครบ' using errcode = '22023'; end if;
  end if;
  if jsonb_typeof(p->'rows') is distinct from 'array' or jsonb_array_length(p->'rows') > 300 then raise exception 'รายชื่อนักเรียนไม่ถูกต้อง' using errcode = '22023'; end if;
  if v_none and jsonb_array_length(p->'rows') > 0 then raise exception 'เลือก "ไม่มีนักเรียนที่ต้องติดตาม" แล้ว ต้องไม่มีรายชื่อ' using errcode = '22023'; end if;
  if v_send and not v_none and jsonb_array_length(p->'rows') = 0 then raise exception 'เพิ่มรายชื่อนักเรียน หรือเลือก "ไม่มีนักเรียนที่ต้องติดตาม"' using errcode = '22023'; end if;
  begin
    if v_id is null then
      insert into public.fu_reports (round_id, user_id, name, dept, kind, course_id, code, course, credit, rooms) values (v.id, auth.uid(), v_name, v_dept, v_kind, c.id, c.code, c.name, c.credit, v_rooms) returning id into v_id;
    end if;
    update public.fu_reports set name = v_name, dept = v_dept, course_id = c.id, code = c.code, course = c.name, credit = c.credit, rooms = v_rooms, score_type = v_type, pre_full = pf, pre_min = pm, mid_full = mf, mid_min = mm,
      total_periods = v_tot, done_periods = v_done, none = v_none, status = case when v_send then 'sent' when r.status = 'returned' then 'returned' else 'draft' end,
      sent_at = case when v_send then now() end, note = case when v_send then null else r.note end, updated_at = clock_timestamp() where id = v_id;
  exception when unique_violation then raise exception 'มีรายงานของวิชานี้ในรอบนี้แล้ว เปิดอันเดิมแล้วเพิ่มห้องได้' using errcode = '22023'; end;
  delete from public.fu_rows where report_id = v_id;
  for x in select e from jsonb_array_elements(p->'rows') e loop
    select * into s from public.students where id = x->>'s' and status = 'studying';
    if not found or not (s.grade || '/' || s.room) = any (v_rooms) then raise exception 'นักเรียนรหัส % ไม่ได้อยู่ในห้องที่เลือก', left(x->>'s', 10) using errcode = '22023'; end if;
    a := null; b := null; z := null; v_cause := btrim(coalesce(x->>'cause', '')); v_fix := btrim(coalesce(x->>'fix', ''));
    if length(v_cause) > 500 or length(v_fix) > 500 then raise exception 'สาเหตุ / แนวทางแก้ไข ยาวเกิน 500 ตัวอักษร' using errcode = '22023'; end if;
    if v_kind = 'score' then
      if v_type <> 'mid' then a := private.fu_n(x, 'pre', 500); if a > pf then raise exception 'เลขที่ % ห้อง %/%: คะแนนก่อนเรียนเกินคะแนนเต็ม', s.no, s.grade, s.room using errcode = '22023'; end if; end if;
      if v_type <> 'pre' then b := private.fu_n(x, 'mid', 500); if b > mf then raise exception 'เลขที่ % ห้อง %/%: คะแนนกลางภาคเกินคะแนนเต็ม', s.no, s.grade, s.room using errcode = '22023'; end if; end if;
      if v_send and ((v_type <> 'mid' and a is null) or (v_type <> 'pre' and b is null)) then raise exception 'เลขที่ % ห้อง %/%: ใส่คะแนนให้ครบ', s.no, s.grade, s.room using errcode = '22023'; end if;
      if v_send and not coalesce(a < pm, false) and not coalesce(b < mm, false) then raise exception 'เลขที่ % ห้อง %/%: คะแนนถึงเกณฑ์แล้ว ไม่ต้องอยู่ในรายการ', s.no, s.grade, s.room using errcode = '22023'; end if;
    else
      z := private.fu_n(x, 'absent', 400);
      if z > v_done then raise exception 'เลขที่ % ห้อง %/%: คาบที่ขาดเกินคาบที่สอนไปแล้ว', s.no, s.grade, s.room using errcode = '22023'; end if;
      if v_send and coalesce(z, 0) = 0 then raise exception 'เลขที่ % ห้อง %/%: ใส่จำนวนคาบที่ขาดเรียน', s.no, s.grade, s.room using errcode = '22023'; end if;
    end if;
    if v_send and (v_cause = '' or v_fix = '') then raise exception 'เลขที่ % ห้อง %/%: ใส่สาเหตุและแนวทางแก้ไข', s.no, s.grade, s.room using errcode = '22023'; end if;
    insert into public.fu_rows (report_id, student_id, name, grade, room, no, pre, mid, absent, cause, fix)
    values (v_id, s.id, s.prefix || s.first_name || ' ' || s.last_name, s.grade, s.room, s.no, a, b, z, nullif(v_cause, ''), nullif(v_fix, '')) on conflict do nothing;
    v_n := v_n + 1;
  end loop;
  if v_send then perform private.acad_log('fu', case v_kind when 'score' then 'ส่งรายงานคะแนน' else 'ส่งรายงานเวลาเรียน' end, c.code || ' ' || c.name || ' · ' || array_to_string(v_rooms, ', ') || ' · ' || v_n || ' คน', v_id::text); end if;
  return public.fu_report(v_id);
end $$;
-- recall = the teacher takes a sent report back; return = head / งานวัดผล with a reason; delete = own draft
create function public.fu_report_action(p_id uuid, p_action text, p_note text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.fu_reports; v public.fu_rounds; v_note text := btrim(coalesce(p_note, ''));
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  select * into r from public.fu_reports where id = p_id for update;
  if not found or not (r.user_id = auth.uid() or private.fu_manages(r.dept)) then raise exception 'ไม่พบรายงานนี้' using errcode = 'P0002'; end if;
  select * into v from public.fu_rounds where id = r.round_id;
  if p_action = 'recall' and r.user_id = auth.uid() and r.status = 'sent' then
    if not (case r.kind when 'score' then v.open_score else v.open_time end) then raise exception 'งานวัดผลปิดรับรายการนี้แล้ว ให้หัวหน้ากลุ่มสาระหรืองานวัดผลติดต่อกลับ' using errcode = '22023'; end if;
    update public.fu_reports set status = 'draft', sent_at = null, updated_at = clock_timestamp() where id = p_id;
  elsif p_action = 'return' and r.status = 'sent' and private.fu_manages(r.dept) then
    if length(v_note) not between 3 and 300 then raise exception 'ใส่เหตุผลที่ส่งกลับ' using errcode = '22023'; end if;
    update public.fu_reports set status = 'returned', note = v_note, updated_at = clock_timestamp() where id = p_id;
    perform private.push_notify(array[r.user_id], 'TK Follow Up: รายงานถูกส่งกลับให้แก้', r.code || ' ' || r.course || ' · ' || v_note, '#/fu?e=' || p_id, 'fu-returned');
  elsif p_action = 'delete' and r.user_id = auth.uid() and r.status <> 'sent' then
    delete from public.fu_reports where id = p_id;
  else raise exception 'ทำรายการนี้ไม่ได้ โหลดหน้าใหม่' using errcode = 'PT409'; end if;
  perform private.acad_log('fu', case p_action when 'recall' then 'ดึงรายงานกลับมาแก้' when 'return' then 'ส่งรายงานกลับให้แก้' else 'ลบร่างรายงาน' end, r.name || ' · ' || r.code || ' ' || r.course || case when p_action = 'return' then ' · ' || v_note else '' end, p_id::text);
  return jsonb_build_object('ok', true);
end $$;

-- heads: own กลุ่มสาระ; menu admins + executives: everyone. Drafts are only counted, never shown
create function public.fu_status(p_round uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_term text; v_all boolean := private.fu_all(); v_depts text[];
begin
  select term into v_term from public.fu_rounds where id = p_round;
  v_depts := array(select h.dept from public.ss_heads h where h.user_id = auth.uid());
  if v_term is null or not coalesce(private.is_staff(), false) or not (v_all or cardinality(v_depts) > 0) then raise exception 'เฉพาะหัวหน้ากลุ่มสาระ งานวัดผล และผู้บริหาร' using errcode = '42501'; end if;
  return jsonb_build_object(
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.name, ''), p.email), 'dept', s.dept, 'rooms', coalesce(t.rooms, '[]'), 'added', coalesce(t.added, '[]')) order by s.dept nulls last, p.name), '[]')
       from public.profiles p left join public.ss_people s on s.user_id = p.id
       left join (select q.user_id, jsonb_agg(distinct q.room) rooms, jsonb_agg(distinct q.room) filter (where q.added) added from private.fu_teach(v_term) q group by 1) t on t.user_id = p.id
      where p.staff_status = 'active' and p.role in ('teacher', 'inspector', 'grade_head', 'counselor', 'admin') and (v_all or s.dept = any (v_depts))),
    'reports', (select coalesce(jsonb_agg(private.fu_json(r) || jsonb_build_object('user', r.user_id) order by r.dept nulls last, r.name, r.kind, r.code), '[]') from public.fu_reports r
      where r.round_id = p_round and r.status <> 'draft' and (v_all or r.dept = any (v_depts))),
    'drafts', (select coalesce(jsonb_agg(distinct r.user_id), '[]') from public.fu_reports r where r.round_id = p_round and r.status = 'draft' and (v_all or r.dept = any (v_depts))));
end $$;
create function public.fu_round_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.fu_rounds; o public.fu_rounds; v_id uuid := nullif(p->>'id', '')::uuid;
begin
  if auth.uid() is null or not private.acad_menu('fu') then raise exception 'เฉพาะงานวัดผล (ผู้ดูแลเมนูนี้)' using errcode = '42501'; end if;
  if v_id is null then
    if coalesce(p->>'term', '') !~ '^[12]/25[0-9]{2}$' or coalesce(p->>'no', '') !~ '^[1-9]$' then raise exception 'ภาคเรียนแบบ 2/2569 และครั้งที่ 1–9' using errcode = '22023'; end if;
    insert into public.fu_rounds (term, no) values (p->>'term', (p->>'no')::int) on conflict do nothing returning * into r;
    if r.id is null then raise exception 'มีรอบนี้แล้ว' using errcode = '22023'; end if;
    perform private.acad_log('fu', 'เพิ่มรอบการติดตาม', 'ภาค ' || r.term || ' ครั้งที่ ' || r.no, r.id::text);
    return to_jsonb(r);
  end if;
  select * into o from public.fu_rounds where id = v_id for update;
  if not found then raise exception 'ไม่พบรอบนี้' using errcode = 'P0002'; end if;
  update public.fu_rounds set ref_date = nullif(p->>'ref_date', '')::date, due = nullif(p->>'due', '')::date, open_score = coalesce((p->>'open_score')::boolean, open_score), open_time = coalesce((p->>'open_time')::boolean, open_time) where id = v_id returning * into r;
  if to_jsonb(r) <> to_jsonb(o) then perform private.acad_log('fu', 'ตั้งค่ารอบการติดตาม', 'ภาค ' || r.term || ' ครั้งที่ ' || r.no || ' · คะแนน ' || case when r.open_score then 'เปิด' else 'ปิด' end || ' · เวลาเรียน ' || case when r.open_time then 'เปิด' else 'ปิด' end || ' · กำหนดส่ง ' || coalesce(r.due::text, '-'), v_id::text); end if;
  return to_jsonb(r);
end $$;
create function public.fu_criteria_set(p_round uuid, p_dept text, p_pre numeric, p_mid numeric) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.fu_manages(p_dept) then raise exception 'เฉพาะหัวหน้ากลุ่มสาระนี้หรืองานวัดผล' using errcode = '42501'; end if;
  if p_pre not between 1 and 100 or p_mid not between 1 and 100 then raise exception 'เกณฑ์เป็นร้อยละ 1–100' using errcode = '22023'; end if;
  insert into public.fu_criteria (round_id, dept, pre_pct, mid_pct, by_name) values (p_round, p_dept, p_pre, p_mid, private.acad_name(auth.uid()))
  on conflict (round_id, dept) do update set pre_pct = excluded.pre_pct, mid_pct = excluded.mid_pct, by_name = excluded.by_name, at = now();
  perform private.acad_log('fu', 'ตั้งเกณฑ์การประกันคะแนน', p_dept || ' · ก่อนเรียน ' || coalesce(p_pre::text, '-') || '% · กลางภาค ' || coalesce(p_mid::text, '-') || '%', p_round::text);
  return jsonb_build_object('ok', true);
end $$;
create function public.fu_rooms_set(p_term text, p_user uuid, p_rooms text[]) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_dept text;
begin
  select dept into v_dept from public.ss_people where user_id = p_user;
  if auth.uid() is null or not private.fu_manages(v_dept) then raise exception 'เฉพาะหัวหน้ากลุ่มสาระของครูคนนี้หรืองานวัดผล' using errcode = '42501'; end if;
  if not exists (select 1 from public.fu_rounds where term = p_term) or cardinality(p_rooms) > 30 then raise exception 'ข้อมูลไม่ถูกต้อง' using errcode = '22023'; end if;
  if exists (select 1 from unnest(p_rooms) x where not exists (select 1 from public.students s where s.status = 'studying' and s.grade || '/' || s.room = x)) then raise exception 'ไม่มีห้องนี้ในทะเบียนนักเรียน' using errcode = '22023'; end if;
  delete from public.fu_rooms_add where term = p_term and user_id = p_user and not room = any (p_rooms);
  insert into public.fu_rooms_add (term, user_id, room, by_name) select p_term, p_user, x, private.acad_name(auth.uid()) from unnest(p_rooms) x on conflict do nothing;
  perform private.acad_log('fu', 'กำหนดห้องที่สอนเพิ่ม', coalesce(private.acad_name(p_user), '-') || ' · ' || coalesce(nullif(array_to_string(p_rooms, ', '), ''), 'ไม่มี'));
  return jsonb_build_object('ok', true);
end $$;
-- teachers who teach a class and have not sent every open kind; once per 12 hours
create function public.fu_notify(p_round uuid) returns int language plpgsql security definer set search_path = '' as $$
declare v public.fu_rounds; v_to uuid[];
begin
  if auth.uid() is null or not private.acad_menu('fu') then raise exception 'เฉพาะงานวัดผล (ผู้ดูแลเมนูนี้)' using errcode = '42501'; end if;
  select * into v from public.fu_rounds where id = p_round for update;
  if not found or not (v.open_score or v.open_time) then raise exception 'เปิดรับก่อนจึงแจ้งเตือนได้' using errcode = '22023'; end if;
  if v.notified_at > now() - interval '12 hours' then raise exception 'แจ้งเตือนไปแล้วเมื่อ % น. เว้นอย่างน้อย 12 ชั่วโมง', to_char(v.notified_at at time zone 'Asia/Bangkok', 'HH24:MI') using errcode = '22023'; end if;
  v_to := array(select distinct t.user_id from private.fu_teach(v.term) t where (v.open_score and not exists (select 1 from public.fu_reports r where r.round_id = v.id and r.user_id = t.user_id and r.kind = 'score' and r.status = 'sent'))
     or (v.open_time and not exists (select 1 from public.fu_reports r where r.round_id = v.id and r.user_id = t.user_id and r.kind = 'time' and r.status = 'sent')));
  update public.fu_rounds set notified_at = now() where id = v.id;
  perform private.push_notify(v_to, 'TK Follow Up: รอรายงานติดตามนักเรียน', 'ภาคเรียน ' || v.term || ' ครั้งที่ ' || v.no || case when v.due is not null then ' · ส่งภายใน ' || to_char(v.due, 'DD/MM/') || (extract(year from v.due)::int + 543) else '' end, '#/fu', 'fu-open');
  perform private.acad_log('fu', 'แจ้งเตือนครูที่ยังไม่ส่ง', 'ภาค ' || v.term || ' ครั้งที่ ' || v.no || ' · ' || cardinality(v_to) || ' คน', v.id::text);
  return cardinality(v_to);
end $$;
do $do$ declare r record; begin
  for r in select p.oid::regprocedure x, n.nspname s from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.proname like 'fu\_%' and n.nspname in ('public', 'private') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.x);
    if r.s = 'public' then execute format('grant execute on function %s to authenticated', r.x); end if;
  end loop; end $do$;
insert into public.fu_rounds (term, no) values ('2/2569', 1);
