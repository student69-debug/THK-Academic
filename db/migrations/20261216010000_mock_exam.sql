-- TK-Academic ศูนย์สอบจำลอง (owner, 16 Dec 2026: "https://sites.google.com/view/tktpat3/ อยากเพิ่มส่วนนี้อีก 1 เมนู", then
-- "ทำแบบเล็กก่อน ไม่มีระบบทำข้อสอบ เริ่มเลย"). Registration only: rounds with seats, students (role parent, own linked child)
-- register / confirm 1–2 days before / cancel, managers record attendance + scores, students see results + print a certificate.
-- No exam-taking. Managers = TK-Academic admins + people they tick (mx_staff).

create table public.mx_settings (
  id int primary key default 1 check (id = 1),
  intro text not null default '' check (length(intro) <= 4000),
  by_name text, updated_at timestamptz not null default now()
);
insert into public.mx_settings (intro) values (
'ศูนย์สอบจำลองสำหรับนักเรียนชั้น ม.4 – ม.6 ทุกแผนการเรียน จัดโดยกลุ่มบริหารวิชาการ เพื่อเตรียมความพร้อมสอบเข้ามหาวิทยาลัย (TPAT1 / TPAT3 / TGAT / A-Level)
สอบในคาบชุมนุมวันพุธ คาบ 8–9 (14.20–16.00 น.) ไม่กระทบเวลาเรียน ไม่ต้องทำบันทึกขอเวลาเรียน
1 คน สมัครได้ 1 สิทธิ์ต่อรอบ · กดยืนยันสิทธิ์เข้าสอบล่วงหน้า 1–2 วันก่อนสอบ · เข้าสอบแล้วดูผลคะแนนและพิมพ์เกียรติบัตรได้ในหน้านี้');

create table public.mx_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  by_name text, at timestamptz not null default now()
);

create table public.mx_rounds (
  id uuid primary key default gen_random_uuid(),
  subject text not null check (length(subject) between 1 and 30),
  title text not null check (length(title) between 1 and 150),
  exam_date date not null,
  start_time time not null default '14:20', end_time time not null default '16:00',
  place text not null default 'ห้อง 351' check (length(place) between 1 and 100),
  seats int not null default 40 check (seats between 1 and 300),
  grades int[] not null default '{4,5,6}' check (grades <@ '{1,2,3,4,5,6}' and cardinality(grades) between 1 and 6),
  open boolean not null default true,
  full_score numeric check (full_score > 0 and full_score <= 1000),
  note text check (length(note) <= 1000),
  results_at timestamptz,
  by_user uuid, by_name text,
  at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index mx_rounds_date on public.mx_rounds (exam_date);

create table public.mx_regs (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.mx_rounds(id) on delete cascade,
  student_id text not null, grade int, room int, no int, name text,
  status text not null default 'registered' check (status in ('registered', 'confirmed', 'cancelled')),
  attended boolean, score numeric check (score >= 0),
  by_user uuid, at timestamptz not null default now(), confirmed_at timestamptz, cancelled_at timestamptz
);
create unique index mx_regs_one on public.mx_regs (round_id, student_id) where status <> 'cancelled';
create index mx_regs_round on public.mx_regs (round_id);
create index mx_regs_student on public.mx_regs (student_id);

create or replace function private.mx_manager() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_staff(), false) and (private.acad_admin() or exists (select 1 from public.mx_staff m where m.user_id = auth.uid()))
$$;
revoke all on function private.mx_manager() from public, anon;
grant execute on function private.mx_manager() to authenticated;   -- the mx_regs read policy calls it as the caller

do $$
declare t text;
begin
  foreach t in array array['mx_settings', 'mx_staff', 'mx_rounds', 'mx_regs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy "staff only" on public.%I as restrictive for select to authenticated using ((select private.is_staff()))', t);
    execute format('create trigger zz_readonly_guard before insert or update or delete on public.%I for each statement execute function private.readonly_guard()', t);
  end loop;
end $$;
create policy "staff read mx_settings" on public.mx_settings for select to authenticated using ((select private.is_staff()));
create policy "staff read mx_staff" on public.mx_staff for select to authenticated using ((select private.is_staff()));
create policy "staff read mx_rounds" on public.mx_rounds for select to authenticated using ((select private.is_staff()));
-- the list of registered students (names, classes, scores): managers and executives only
create policy "managers read mx_regs" on public.mx_regs for select to authenticated
  using ((select private.mx_manager()) or (select private.my_role()) = 'executive');

alter table public.acad_history drop constraint acad_history_menu_check;
alter table public.acad_history add constraint acad_history_menu_check
  check (menu = any (array['sv','lp','tt','sub','admins','ol','home','news','cal','mx']));

create or replace function private.mx_today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Bangkok')::date
$$;
revoke all on function private.mx_today() from public, anon, authenticated;

/* ---------- managers ---------- */
create or replace function public.mx_staff_set(p_user uuid, p_on boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if not private.acad_admin() then raise exception 'เฉพาะผู้ดูแล TK-Academic' using errcode = '42501'; end if;
  select name into v_name from public.profiles where id = p_user and role not in ('pending', 'parent', 'security');
  if not found then raise exception 'ไม่พบบัญชีครูนี้' using errcode = '22023'; end if;
  if p_on then
    insert into public.mx_staff (user_id, by_name) values (p_user, private.acad_name(auth.uid())) on conflict (user_id) do nothing;
    perform private.acad_log('mx', 'ให้สิทธิ์ผู้ดูแลศูนย์สอบจำลอง', coalesce(v_name, ''));
  else
    delete from public.mx_staff where user_id = p_user;
    perform private.acad_log('mx', 'เอาสิทธิ์ผู้ดูแลศูนย์สอบจำลองออก', coalesce(v_name, ''));
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.mx_settings_save(p_intro text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.mx_manager() then raise exception 'เฉพาะผู้ดูแลศูนย์สอบจำลอง' using errcode = '42501'; end if;
  if length(coalesce(p_intro, '')) > 4000 then raise exception 'รายละเอียดยาวเกิน 4000 ตัวอักษร' using errcode = '22023'; end if;
  update public.mx_settings set intro = btrim(coalesce(p_intro, '')), by_name = private.acad_name(auth.uid()), updated_at = now() where id = 1;
  perform private.acad_log('mx', 'แก้รายละเอียดโครงการ', '');
  return jsonb_build_object('ok', true);
end $$;

-- p: {id?, subject, title, exam_date, start_time, end_time, place, seats, grades[], open, full_score, note}
create or replace function public.mx_round_save(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := coalesce(private.as_uuid(p->>'id'), gen_random_uuid());
  v_subject text := btrim(coalesce(p->>'subject', ''));
  v_title text := btrim(coalesce(p->>'title', ''));
  v_date date; v_s time; v_e time; v_seats int; v_full numeric; v_grades int[];
  v_taken int; v_new boolean;
begin
  if not private.mx_manager() then raise exception 'เฉพาะผู้ดูแลศูนย์สอบจำลอง' using errcode = '42501'; end if;
  if v_subject = '' or length(v_subject) > 30 then raise exception 'ชื่อย่อวิชา 1–30 ตัวอักษร' using errcode = '22023'; end if;
  if v_title = '' or length(v_title) > 150 then raise exception 'ชื่อวิชา 1–150 ตัวอักษร' using errcode = '22023'; end if;
  begin
    v_date := (p->>'exam_date')::date;
    v_s := coalesce(nullif(p->>'start_time', '')::time, '14:20'); v_e := coalesce(nullif(p->>'end_time', '')::time, '16:00');
    v_seats := coalesce(nullif(p->>'seats', '')::int, 40);
    v_full := nullif(p->>'full_score', '')::numeric;
    v_grades := coalesce((select array_agg(distinct x::int order by x::int) from jsonb_array_elements_text(coalesce(p->'grades', '[4,5,6]')) x), '{}');
  exception when others then raise exception 'ข้อมูลรอบสอบไม่ถูกต้อง' using errcode = '22023'; end;
  if v_date is null or v_e <= v_s then raise exception 'วันที่ / เวลาไม่ถูกต้อง' using errcode = '22023'; end if;
  if v_seats not between 1 and 300 then raise exception 'จำนวนที่นั่ง 1–300' using errcode = '22023'; end if;
  if v_full is not null and (v_full <= 0 or v_full > 1000) then raise exception 'คะแนนเต็ม 1–1000' using errcode = '22023'; end if;
  if cardinality(v_grades) = 0 or not (v_grades <@ '{1,2,3,4,5,6}') then raise exception 'เลือกระดับชั้นที่สมัครได้' using errcode = '22023'; end if;
  select count(*) into v_taken from public.mx_regs where round_id = v_id and status <> 'cancelled';
  if v_seats < v_taken then raise exception 'มีผู้สมัครแล้ว % คน ลดที่นั่งต่ำกว่านี้ไม่ได้', v_taken using errcode = '22023'; end if;
  if v_full is not null and exists (select 1 from public.mx_regs where round_id = v_id and score > v_full) then
    raise exception 'มีคะแนนที่บันทึกไว้สูงกว่าคะแนนเต็มนี้' using errcode = '22023'; end if;
  v_new := not exists (select 1 from public.mx_rounds where id = v_id);
  insert into public.mx_rounds (id, subject, title, exam_date, start_time, end_time, place, seats, grades, open, full_score, note, by_user, by_name)
  values (v_id, v_subject, v_title, v_date, v_s, v_e, coalesce(nullif(left(btrim(coalesce(p->>'place', '')), 100), ''), 'ห้อง 351'),
          v_seats, v_grades, coalesce((p->>'open')::boolean, true), v_full, nullif(left(btrim(coalesce(p->>'note', '')), 1000), ''),
          auth.uid(), private.acad_name(auth.uid()))
  on conflict (id) do update set subject = excluded.subject, title = excluded.title, exam_date = excluded.exam_date,
    start_time = excluded.start_time, end_time = excluded.end_time, place = excluded.place, seats = excluded.seats,
    grades = excluded.grades, open = excluded.open, full_score = excluded.full_score, note = excluded.note, updated_at = now();
  perform private.acad_log('mx', case when v_new then 'เพิ่มรอบสอบ' else 'แก้รอบสอบ' end,
    v_subject || ' · ' || private.acad_d(v_date) || case when coalesce((p->>'open')::boolean, true) then '' else ' · ปิดรับสมัคร' end, v_id::text);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.mx_round_delete(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_subject text; v_date date;
begin
  if not private.mx_manager() then raise exception 'เฉพาะผู้ดูแลศูนย์สอบจำลอง' using errcode = '42501'; end if;
  if exists (select 1 from public.mx_regs where round_id = p_id and status <> 'cancelled') then
    raise exception 'รอบนี้มีผู้สมัครแล้ว ลบไม่ได้ (ปิดรับสมัครแทน)' using errcode = '22023'; end if;
  delete from public.mx_rounds where id = p_id returning subject, exam_date into v_subject, v_date;
  if v_subject is null then raise exception 'ไม่พบรอบสอบนี้' using errcode = '22023'; end if;
  perform private.acad_log('mx', 'ลบรอบสอบ', v_subject || ' · ' || private.acad_d(v_date), p_id::text);
  return jsonb_build_object('ok', true);
end $$;

-- p_rows: [{id, attended: true|false|null, score: number|null}]; p_publish = show results to students (first time notifies them)
create or replace function public.mx_results_save(p_round uuid, p_rows jsonb, p_publish boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; v_round public.mx_rounds; v_score numeric; v_n int := 0; v_first boolean;
begin
  if not private.mx_manager() then raise exception 'เฉพาะผู้ดูแลศูนย์สอบจำลอง' using errcode = '42501'; end if;
  select * into v_round from public.mx_rounds where id = p_round for update;
  if not found then raise exception 'ไม่พบรอบสอบนี้' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_rows, '[]')) <> 'array' or jsonb_array_length(coalesce(p_rows, '[]')) > 300 then
    raise exception 'ข้อมูลผลสอบไม่ถูกต้อง' using errcode = '22023'; end if;
  for r in select e from jsonb_array_elements(coalesce(p_rows, '[]')) e loop
    begin v_score := nullif(r.e->>'score', '')::numeric;
    exception when others then raise exception 'คะแนนต้องเป็นตัวเลข' using errcode = '22023'; end;
    if v_score is not null and (v_score < 0 or (v_round.full_score is not null and v_score > v_round.full_score)) then
      raise exception 'คะแนนต้องอยู่ระหว่าง 0 ถึง %', coalesce(v_round.full_score::text, 'คะแนนเต็ม') using errcode = '22023'; end if;
    update public.mx_regs set attended = case when r.e ? 'attended' then (r.e->>'attended')::boolean else attended end,
      score = v_score
    where id = private.as_uuid(r.e->>'id') and round_id = p_round and status <> 'cancelled';
    if found then v_n := v_n + 1; end if;
  end loop;
  v_first := coalesce(p_publish, false) and v_round.results_at is null;
  update public.mx_rounds set results_at = case when coalesce(p_publish, false) then coalesce(results_at, now()) else null end, updated_at = now()
  where id = p_round;
  perform private.acad_log('mx', case when coalesce(p_publish, false) then 'บันทึกและประกาศผล' else 'บันทึกผลสอบ' end,
    v_round.subject || ' · ' || private.acad_d(v_round.exam_date) || ' · ' || v_n || ' คน', p_round::text);
  if v_first then   -- tell the students who were in the room (their TK-Academic devices; no names in the text)
    perform private.push_notify(array(select distinct pl.user_id from public.mx_regs g join public.parent_links pl on pl.student_id = g.student_id
        where g.round_id = p_round and g.status <> 'cancelled' and g.attended),
      'ศูนย์สอบจำลอง: ประกาศผล ' || v_round.subject, 'ผลสอบรอบ ' || private.acad_d(v_round.exam_date) || ' ออกแล้ว ดูคะแนนและเกียรติบัตรได้ที่ TK-Academic',
      '#/academic', 'mx');
  end if;
  return jsonb_build_object('ok', true, 'saved', v_n);
end $$;

/* ---------- students (role parent, own linked studying child) ---------- */
create or replace function private.mx_kid(p_student text) returns public.students language sql stable security definer set search_path = '' as $$
  select s.* from public.students s join public.parent_links pl on pl.student_id = s.id
  where pl.user_id = auth.uid() and s.id = p_student and s.status = 'studying'
    and coalesce((select role from public.profiles where id = auth.uid()), '') = 'parent'
$$;
revoke all on function private.mx_kid(text) from public, anon, authenticated;

create or replace function public.mx_student_view()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_today date := private.mx_today();
begin
  if coalesce((select role from public.profiles where id = auth.uid()), '') <> 'parent' then
    raise exception 'สำหรับบัญชีนักเรียน' using errcode = '42501'; end if;
  return jsonb_build_object('today', v_today, 'intro', (select intro from public.mx_settings where id = 1), 'kids', coalesce((
    select jsonb_agg(jsonb_build_object('sid', s.id, 'name', coalesce(s.prefix, '') || coalesce(s.first_name, '') || ' ' || coalesce(s.last_name, ''),
      'g', s.grade, 'r', s.room, 'no', s.no,
      'rounds', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'subject', r.subject, 'title', r.title, 'date', r.exam_date,
          's', to_char(r.start_time, 'HH24:MI'), 'e', to_char(r.end_time, 'HH24:MI'), 'place', r.place, 'seats', r.seats, 'note', r.note,
          'taken', (select count(*) from public.mx_regs x where x.round_id = r.id and x.status <> 'cancelled')) order by r.exam_date, r.start_time)
        from public.mx_rounds r where r.open and r.exam_date > v_today and s.grade = any (r.grades)), '[]'),
      'mine', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'round', r.id, 'subject', r.subject, 'title', r.title, 'date', r.exam_date,
          's', to_char(r.start_time, 'HH24:MI'), 'e', to_char(r.end_time, 'HH24:MI'), 'place', r.place, 'status', g.status,
          'results', r.results_at is not null, 'attended', case when r.results_at is not null then g.attended end,
          'score', case when r.results_at is not null then g.score end, 'full', case when r.results_at is not null then r.full_score end) order by r.exam_date desc)
        from public.mx_regs g join public.mx_rounds r on r.id = g.round_id
        where g.student_id = s.id and g.status <> 'cancelled' and r.exam_date >= v_today - 365), '[]')
    ) order by s.grade, s.room)
    from public.parent_links pl join public.students s on s.id = pl.student_id and s.status = 'studying'
    where pl.user_id = auth.uid()), '[]'));
end $$;

create or replace function public.mx_register(p_round uuid, p_student text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.students; r public.mx_rounds; v_taken int; v_id uuid;
begin
  s := private.mx_kid(p_student);
  if s.id is null then raise exception 'สมัครได้เฉพาะนักเรียนที่เข้าระบบอยู่' using errcode = '42501'; end if;
  select * into r from public.mx_rounds where id = p_round for update;   -- one seat count at a time
  if not found or not r.open then raise exception 'รอบนี้ปิดรับสมัครแล้ว' using errcode = '22023'; end if;
  if r.exam_date <= private.mx_today() then raise exception 'สมัครได้ถึงก่อนวันสอบ 1 วัน' using errcode = '22023'; end if;
  if not (s.grade = any (r.grades)) then raise exception 'รอบนี้ไม่เปิดรับระดับชั้นของคุณ' using errcode = '22023'; end if;
  if exists (select 1 from public.mx_regs where round_id = p_round and student_id = s.id and status <> 'cancelled') then
    raise exception 'คุณสมัครรอบนี้แล้ว' using errcode = '22023'; end if;
  select count(*) into v_taken from public.mx_regs where round_id = p_round and status <> 'cancelled';
  if v_taken >= r.seats then raise exception 'ที่นั่งเต็มแล้ว' using errcode = '22023'; end if;
  insert into public.mx_regs (round_id, student_id, grade, room, no, name, by_user)
  values (p_round, s.id, s.grade, s.room, s.no, coalesce(s.prefix, '') || coalesce(s.first_name, '') || ' ' || coalesce(s.last_name, ''), auth.uid())
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- p_action: confirm (from 2 days before until the day before) | cancel (until the day before)
create or replace function public.mx_reg_action(p_reg uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare g public.mx_regs; r public.mx_rounds; v_today date := private.mx_today();
begin
  select * into g from public.mx_regs where id = p_reg for update;
  if not found or (private.mx_kid(g.student_id)).id is null then raise exception 'ไม่พบการสมัครนี้' using errcode = '42501'; end if;
  select * into r from public.mx_rounds where id = g.round_id;
  if g.status = 'cancelled' then raise exception 'ยกเลิกไปแล้ว' using errcode = '22023'; end if;
  if r.exam_date <= v_today then raise exception 'เลยกำหนดแล้ว (ทำได้ถึงก่อนวันสอบ 1 วัน)' using errcode = '22023'; end if;
  if p_action = 'confirm' then
    if g.status = 'confirmed' then return jsonb_build_object('ok', true); end if;
    if r.exam_date - v_today > 2 then raise exception 'ยืนยันสิทธิ์ได้ตั้งแต่ 2 วันก่อนสอบ' using errcode = '22023'; end if;
    update public.mx_regs set status = 'confirmed', confirmed_at = now() where id = p_reg;
  elsif p_action = 'cancel' then
    update public.mx_regs set status = 'cancelled', cancelled_at = now() where id = p_reg;
  else raise exception 'คำสั่งไม่ถูกต้อง' using errcode = '22023'; end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.mx_staff_set(uuid, boolean), public.mx_settings_save(text), public.mx_round_save(jsonb), public.mx_round_delete(uuid),
  public.mx_results_save(uuid, jsonb, boolean), public.mx_student_view(), public.mx_register(uuid, text), public.mx_reg_action(uuid, text) from public, anon;
grant execute on function public.mx_staff_set(uuid, boolean), public.mx_settings_save(text), public.mx_round_save(jsonb), public.mx_round_delete(uuid),
  public.mx_results_save(uuid, jsonb, boolean), public.mx_student_view(), public.mx_register(uuid, text), public.mx_reg_action(uuid, text) to authenticated;
