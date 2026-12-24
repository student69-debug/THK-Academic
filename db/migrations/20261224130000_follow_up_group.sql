-- TK Follow Up to Success, part 2 (owner, 24 Dec 2026): วัดผลกลุ่มสาระ, checking, subjects per teacher, group data, sending the group's report to งานวัดผล
create table public.fu_staff (
  dept text not null check (length(dept) between 1 and 80), user_id uuid not null references auth.users(id) on delete cascade,
  by_name text, at timestamptz not null default now(), primary key (dept, user_id));
create index fu_staff_user on public.fu_staff (user_id);
create table public.fu_loads (
  term text not null, user_id uuid not null references auth.users(id) on delete cascade, course_id uuid not null references public.fu_courses(id),
  by_name text, at timestamptz not null default now(), primary key (term, user_id, course_id));
create index fu_loads_user on public.fu_loads (user_id);
create index fu_loads_course on public.fu_loads (course_id);
create table public.fu_groups (
  round_id uuid not null references public.fu_rounds(id), dept text not null, kind text not null check (kind in ('score', 'time')),
  status text not null check (status in ('open', 'sent', 'returned', 'received')),
  comment text check (length(comment) <= 1000), sent_name text, sent_at timestamptz, note text, updated_at timestamptz not null default now(),
  primary key (round_id, dept, kind));
alter table public.fu_reports drop constraint fu_reports_status_check;
alter table public.fu_reports add constraint fu_reports_status_check check (status in ('draft', 'sent', 'returned', 'passed'));
alter table public.fu_reports add column passed_name text, add column passed_at timestamptz;
do $do$ declare t text; begin
  foreach t in array array['fu_staff', 'fu_loads', 'fu_groups'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('create trigger zz_readonly_guard before insert or update or delete on public.%I for each statement execute function private.readonly_guard()', t);
  end loop; end $do$;

-- กลุ่มสาระ the caller looks after: as head (ss_heads) or วัดผลกลุ่มสาระ (fu_staff)
create function private.fu_my_depts() returns text[] language sql stable security definer set search_path = '' as $$
  select case when coalesce(private.is_staff(), false) then array(select h.dept from public.ss_heads h where h.user_id = auth.uid() union select s.dept from public.fu_staff s where s.user_id = auth.uid()) else '{}' end $$;
create or replace function private.fu_reads(p_dept text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_staff() and (private.fu_all() or p_dept = any (private.fu_my_depts())), false) $$;
create or replace function private.fu_manages(p_dept text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_staff() and (private.acad_menu('fu') or p_dept = any (private.fu_my_depts())), false) $$;
create function private.fu_locked(p_round uuid, p_dept text, p_kind text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.fu_groups g where g.round_id = p_round and g.dept = p_dept and g.kind = p_kind and g.status in ('sent', 'received')) $$;
-- has this teacher sent a kind: every subject set for them, or (no subjects set) at least one
create function private.fu_done(p_round uuid, p_term text, p_user uuid, p_kind text) returns boolean language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.fu_loads l where l.term = p_term and l.user_id = p_user)
    then not exists (select 1 from public.fu_loads l where l.term = p_term and l.user_id = p_user and not exists (select 1 from public.fu_reports r where r.round_id = p_round and r.user_id = p_user and r.kind = p_kind and r.course_id = l.course_id and r.status in ('sent', 'passed')))
    else exists (select 1 from public.fu_reports r where r.round_id = p_round and r.user_id = p_user and r.kind = p_kind and r.status in ('sent', 'passed')) end $$;

create or replace function public.fu_home(p_round uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v public.fu_rounds; v_dept text;
begin
  if not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  select * into v from public.fu_rounds where id = p_round;
  if not found then select * into v from public.fu_rounds order by split_part(term, '/', 2) desc, split_part(term, '/', 1) desc, no desc limit 1; end if;
  select dept into v_dept from public.ss_people where user_id = auth.uid();
  return jsonb_build_object('rounds', (select coalesce(jsonb_agg(to_jsonb(x) order by split_part(x.term, '/', 2) desc, split_part(x.term, '/', 1) desc, x.no desc), '[]') from public.fu_rounds x),
    'round', v.id, 'dept', v_dept, 'head', private.fu_heads(v_dept), 'heads', to_jsonb(private.fu_my_depts()),
    'is_head', exists (select 1 from public.ss_heads h where h.user_id = auth.uid()),
    'rooms', (select coalesce(jsonb_agg(distinct t.room), '[]') from private.fu_teach(v.term) t where t.user_id = auth.uid()),
    'loads', (select coalesce(jsonb_agg(l.course_id), '[]') from public.fu_loads l where l.term = v.term and l.user_id = auth.uid()),
    'locked', jsonb_build_object('score', private.fu_locked(v.id, v_dept, 'score'), 'time', private.fu_locked(v.id, v_dept, 'time')),
    'criteria', (select coalesce(jsonb_agg(jsonb_build_object('dept', c.dept, 'pre_pct', c.pre_pct, 'mid_pct', c.mid_pct)), '[]') from public.fu_criteria c where c.round_id = v.id),
    'courses', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'credit', c.credit) order by c.code), '[]') from public.fu_courses c),
    'reports', (select coalesce(jsonb_agg(private.fu_json(r) order by r.kind, r.code), '[]') from public.fu_reports r where r.round_id = v.id and r.user_id = auth.uid()));
end $$;
create or replace function public.fu_status(p_round uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_term text; v_all boolean := private.fu_all(); v_depts text[] := private.fu_my_depts();
begin
  select term into v_term from public.fu_rounds where id = p_round;
  if v_term is null or not coalesce(private.is_staff(), false) or not (v_all or cardinality(v_depts) > 0) then raise exception 'เฉพาะหัวหน้ากลุ่มสาระ วัดผลกลุ่มสาระ งานวัดผล และผู้บริหาร' using errcode = '42501'; end if;
  return jsonb_build_object(
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.name, ''), p.email), 'dept', s.dept, 'rooms', coalesce(t.rooms, '[]'), 'added', coalesce(t.added, '[]'),
         'loads', (select coalesce(jsonb_agg(l.course_id), '[]') from public.fu_loads l where l.term = v_term and l.user_id = p.id)) order by s.dept nulls last, p.name), '[]')
       from public.profiles p left join public.ss_people s on s.user_id = p.id
       left join (select q.user_id, jsonb_agg(distinct q.room) rooms, jsonb_agg(distinct q.room) filter (where q.added) added from private.fu_teach(v_term) q group by 1) t on t.user_id = p.id
      where p.staff_status = 'active' and p.role in ('teacher', 'inspector', 'grade_head', 'counselor', 'admin') and (v_all or s.dept = any (v_depts))),
    'reports', (select coalesce(jsonb_agg(private.fu_json(r) || jsonb_build_object('user', r.user_id) order by r.dept nulls last, r.name, r.kind, r.code), '[]') from public.fu_reports r
      where r.round_id = p_round and r.status <> 'draft' and (v_all or r.dept = any (v_depts))),
    'drafts', (select coalesce(jsonb_agg(distinct r.user_id), '[]') from public.fu_reports r where r.round_id = p_round and r.status = 'draft' and (v_all or r.dept = any (v_depts))),
    'groups', (select coalesce(jsonb_agg(to_jsonb(g)), '[]') from public.fu_groups g where g.round_id = p_round and (v_all or g.dept = any (v_depts))),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('dept', k.dept, 'id', k.user_id, 'name', private.acad_name(k.user_id)) order by k.dept), '[]') from public.fu_staff k where v_all or k.dept = any (v_depts)));
end $$;
do $do$ declare d text; n text; begin
  d := replace(pg_get_functiondef('public.fu_report_save(jsonb)'::regprocedure), chr(13), '');
  n := replace(d, 'if r.status = ''sent'' then raise exception ''ส่งรายงานแล้ว กด "ดึงกลับมาแก้" ก่อน''', 'if r.status in (''sent'', ''passed'') then raise exception ''ส่งรายงานแล้ว แก้ไม่ได้ (ยังไม่ตรวจ: กด "ดึงกลับมาแก้" · ตรวจผ่านแล้ว: ให้หัวหน้ากลุ่มสาระส่งกลับ)''');
  if n = d then raise exception 'save 1'; end if; d := n;
  n := replace(d, '  v_name := private.acad_name(auth.uid());', '  v_name := private.acad_name(auth.uid());
  if private.fu_locked(v.id, v_dept, v_kind) then raise exception ''กลุ่มสาระส่งรายงานนี้ให้งานวัดผลแล้ว ให้หัวหน้ากลุ่มสาระดึงกลับก่อน'' using errcode = ''22023''; end if;');
  if n = d then raise exception 'save 2'; end if; execute n;
  d := replace(pg_get_functiondef('public.fu_course_save(text,text,numeric)'::regprocedure), chr(13), '');
  n := replace(d, '(private.acad_menu(''fu'') or c.by_user = auth.uid())', '(private.acad_menu(''fu'') or c.by_user = auth.uid() or cardinality(private.fu_my_depts()) > 0)');
  if n = d then raise exception 'course 1'; end if; d := n;
  n := replace(d, 'where id = c.id returning * into c;', 'where id = c.id returning * into c;
      update public.fu_reports set course = c.name, credit = c.credit where course_id = c.id and status <> ''passed'';');
  if n = d then raise exception 'course 2'; end if; execute n;
  d := replace(pg_get_functiondef('public.fu_notify(uuid)'::regprocedure), chr(13), '');
  n := regexp_replace(d, 'where \(v\.open_score and not exists.*?r\.status = ''sent''\)\)\);', 'where (v.open_score and not private.fu_done(v.id, v.term, t.user_id, ''score'')) or (v.open_time and not private.fu_done(v.id, v.term, t.user_id, ''time'')));');
  if n = d or n like '%r.status = ''sent''%' then raise exception 'notify'; end if; execute n;
end $do$;
create or replace function public.fu_report_action(p_id uuid, p_action text, p_note text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.fu_reports; v public.fu_rounds; v_note text := btrim(coalesce(p_note, ''));
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  select * into r from public.fu_reports where id = p_id for update;
  if not found or not (r.user_id = auth.uid() or private.fu_manages(r.dept)) then raise exception 'ไม่พบรายงานนี้' using errcode = 'P0002'; end if;
  select * into v from public.fu_rounds where id = r.round_id;
  if r.status in ('sent', 'passed') and private.fu_locked(r.round_id, r.dept, r.kind) then raise exception 'กลุ่มสาระส่งรายงานนี้ให้งานวัดผลแล้ว ให้ดึงรายงานกลุ่มกลับก่อน' using errcode = '22023'; end if;
  if p_action = 'recall' and r.user_id = auth.uid() and r.status = 'sent' then
    if not (case r.kind when 'score' then v.open_score else v.open_time end) then raise exception 'งานวัดผลปิดรับรายการนี้แล้ว ให้ติดต่อหัวหน้ากลุ่มสาระหรืองานวัดผล' using errcode = '22023'; end if;
    update public.fu_reports set status = 'draft', sent_at = null, updated_at = clock_timestamp() where id = p_id;
  elsif p_action = 'return' and r.status in ('sent', 'passed') and private.fu_manages(r.dept) then
    if length(v_note) not between 3 and 300 then raise exception 'ใส่เหตุผลที่ส่งกลับ' using errcode = '22023'; end if;
    update public.fu_reports set status = 'returned', note = v_note, passed_name = null, passed_at = null, updated_at = clock_timestamp() where id = p_id;
    perform private.push_notify(array[r.user_id], 'TK Follow Up: รายงานถูกส่งกลับให้แก้', r.code || ' ' || r.course || ' · ' || v_note, '#/fu?e=' || p_id, 'fu-returned');
  elsif p_action = 'delete' and r.user_id = auth.uid() and r.status in ('draft', 'returned') then
    delete from public.fu_reports where id = p_id;
  else raise exception 'ทำรายการนี้ไม่ได้ โหลดหน้าใหม่' using errcode = 'PT409'; end if;
  perform private.acad_log('fu', case p_action when 'recall' then 'ดึงรายงานกลับมาแก้' when 'return' then 'ส่งรายงานกลับให้แก้' else 'ลบร่างรายงาน' end, r.name || ' · ' || r.code || ' ' || r.course || case when p_action = 'return' then ' · ' || v_note else '' end, p_id::text);
  return jsonb_build_object('ok', true);
end $$;
-- checked: all of them or none. The page sends when it saw each report (updated_at), so a report changed since is refused
create function public.fu_pass(p_items jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare x jsonb; r public.fu_reports; n int := 0;
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 300 then raise exception 'ไม่มีรายงานให้ตรวจ' using errcode = '22023'; end if;
  for x in select e from jsonb_array_elements(p_items) e order by e->>'id' loop
    select * into r from public.fu_reports where id = (x->>'id')::uuid for update;
    if not found or not private.fu_manages(r.dept) then raise exception 'ไม่มีสิทธิ์ตรวจรายงานนี้' using errcode = '42501'; end if;
    if r.status <> 'sent' or r.updated_at is distinct from (x->>'seen')::timestamptz then raise exception '% %: รายงานเปลี่ยนไปแล้ว โหลดหน้าใหม่', r.code, r.name using errcode = 'PT409'; end if;
    update public.fu_reports set status = 'passed', passed_name = private.acad_name(auth.uid()), passed_at = now(), updated_at = clock_timestamp() where id = r.id;
    perform private.acad_log('fu', 'ตรวจผ่านรายงาน', r.name || ' · ' || r.code || ' ' || r.course, r.id::text); n := n + 1;
  end loop;
  return n;
end $$;
-- every sent / checked report of a กลุ่มสาระ with its students (dashboard, memos, Excel)
create function public.fu_group(p_round uuid, p_dept text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.fu_reads(p_dept) then raise exception 'เฉพาะกลุ่มสาระที่คุณดูแล' using errcode = '42501'; end if;
  return jsonb_build_object('head', private.fu_heads(p_dept),
    'groups', (select coalesce(jsonb_agg(to_jsonb(g)), '[]') from public.fu_groups g where g.round_id = p_round and g.dept = p_dept),
    'reports', (select coalesce(jsonb_agg(private.fu_json(r) || jsonb_build_object('user', r.user_id, 'head', private.fu_heads(r.dept), 'rows',
        (select coalesce(jsonb_agg(to_jsonb(w) - 'report_id' order by w.grade, w.room, w.no nulls last, w.student_id), '[]') from public.fu_rows w where w.report_id = r.id)) order by r.name, r.code), '[]')
      from public.fu_reports r where r.round_id = p_round and r.dept = p_dept and r.status in ('sent', 'passed')));
end $$;
create function public.fu_group_action(p_round uuid, p_dept text, p_kind text, p_action text, p_comment text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare g public.fu_groups; v public.fu_rounds; v_wait int; v_ok int; v_me text := private.acad_name(auth.uid()); v_kind text := case p_kind when 'score' then 'คะแนน' else 'เวลาเรียน' end; v_to uuid[];
begin
  if auth.uid() is null or not private.fu_manages(p_dept) or p_kind not in ('score', 'time') then raise exception 'เฉพาะหัวหน้ากลุ่มสาระ / วัดผลกลุ่มสาระนี้' using errcode = '42501'; end if;
  select * into v from public.fu_rounds where id = p_round for update;   -- one at a time with saves of this round
  if not found then raise exception 'ไม่พบรอบนี้' using errcode = 'P0002'; end if;
  select * into g from public.fu_groups where round_id = p_round and dept = p_dept and kind = p_kind for update;
  if p_action = 'submit' and coalesce(g.status, 'open') in ('open', 'returned') then
    if length(coalesce(p_comment, '')) > 1000 then raise exception 'ความเห็นยาวเกิน 1000 ตัวอักษร' using errcode = '22023'; end if;
    select count(*) filter (where status = 'sent'), count(*) filter (where status = 'passed') into v_wait, v_ok from public.fu_reports where round_id = p_round and dept = p_dept and kind = p_kind;
    if v_wait > 0 then raise exception 'ยังมีรายงานรอตรวจ % ฉบับ ตรวจให้ครบก่อน', v_wait using errcode = '22023'; end if;
    if v_ok = 0 then raise exception 'ยังไม่มีรายงานที่ตรวจผ่าน' using errcode = '22023'; end if;
    insert into public.fu_groups (round_id, dept, kind, status, comment, sent_name, sent_at) values (p_round, p_dept, p_kind, 'sent', nullif(btrim(coalesce(p_comment, '')), ''), v_me, now())
    on conflict (round_id, dept, kind) do update set status = 'sent', comment = excluded.comment, sent_name = excluded.sent_name, sent_at = now(), note = null, updated_at = clock_timestamp();
    v_to := array(select m.user_id from public.acad_menu_admins m where m.menu = 'fu');
    if cardinality(v_to) = 0 then v_to := array(select p.id from public.profiles p where coalesce((p.app_access->>'acad_admin')::boolean, false) and p.staff_status = 'active'); end if;
    perform private.push_notify(v_to, 'TK Follow Up: กลุ่มสาระส่งรายงานแล้ว', p_dept || ' · ' || v_kind || ' · ' || v_ok || ' ฉบับ', '#/fu?tab=group&dept=' || replace(p_dept, ' ', '%20') || '&k=' || p_kind, 'fu-group');
  elsif p_action = 'recall' and g.status = 'sent' then
    update public.fu_groups set status = 'open', sent_at = null, updated_at = clock_timestamp() where round_id = p_round and dept = p_dept and kind = p_kind;
  else raise exception 'ทำรายการนี้ไม่ได้ โหลดหน้าใหม่' using errcode = 'PT409'; end if;
  perform private.acad_log('fu', case p_action when 'submit' then 'ส่งรายงานกลุ่มสาระ' else 'ดึงรายงานกลุ่มกลับ' end, p_dept || ' · ' || v_kind || ' · ครั้งที่ ' || v.no || ' ภาค ' || v.term, p_round::text);
  return jsonb_build_object('ok', true);
end $$;
create function public.fu_staff_set(p_dept text, p_user uuid, p_on boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (private.acad_menu('fu') or (private.is_staff() and exists (select 1 from public.ss_heads h where h.user_id = auth.uid() and h.dept = p_dept))) then raise exception 'เฉพาะหัวหน้ากลุ่มสาระนี้หรืองานวัดผล' using errcode = '42501'; end if;
  if p_on then
    if not exists (select 1 from public.ss_people s join public.profiles p on p.id = s.user_id where p.id = p_user and s.dept = p_dept and p.staff_status = 'active' and p.role in ('teacher', 'inspector', 'grade_head', 'counselor', 'admin')) then raise exception 'เลือกได้เฉพาะครูในกลุ่มสาระนี้' using errcode = '22023'; end if;
    insert into public.fu_staff (dept, user_id, by_name) values (p_dept, p_user, private.acad_name(auth.uid())) on conflict do nothing;
    if found then perform private.push_notify(array[p_user], 'TK Follow Up: คุณเป็นวัดผลกลุ่มสาระ', p_dept || ' · ตรวจรายงานของครูในกลุ่มได้แล้ว', '#/fu?tab=status', 'fu-staff'); end if;
  else delete from public.fu_staff where dept = p_dept and user_id = p_user; end if;
  perform private.acad_log('fu', 'วัดผลกลุ่มสาระ', case when p_on then 'ตั้ง ' else 'เอาออก ' end || coalesce(private.acad_name(p_user), '-') || ' · ' || p_dept);
  return jsonb_build_object('ok', true);
end $$;
create function public.fu_loads_set(p_term text, p_user uuid, p_courses uuid[]) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.fu_manages((select dept from public.ss_people where user_id = p_user)) then raise exception 'เฉพาะหัวหน้ากลุ่มสาระของครูคนนี้หรืองานวัดผล' using errcode = '42501'; end if;
  if not exists (select 1 from public.fu_rounds where term = p_term) or coalesce(cardinality(p_courses), 99) > 30 then raise exception 'ข้อมูลไม่ถูกต้อง' using errcode = '22023'; end if;
  delete from public.fu_loads where term = p_term and user_id = p_user and not course_id = any (p_courses);
  insert into public.fu_loads (term, user_id, course_id, by_name) select p_term, p_user, c.id, private.acad_name(auth.uid()) from public.fu_courses c where c.id = any (p_courses) on conflict do nothing;
  perform private.acad_log('fu', 'กำหนดวิชาที่สอน', coalesce(private.acad_name(p_user), '-') || ' · ' || coalesce((select string_agg(code, ', ' order by code) from public.fu_courses where id = any (p_courses)), 'ไม่กำหนด'));
  return jsonb_build_object('ok', true);
end $$;
create function public.fu_course_delete(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.fu_courses;
begin
  if auth.uid() is null or not (private.acad_menu('fu') or cardinality(private.fu_my_depts()) > 0) then raise exception 'เฉพาะหัวหน้ากลุ่มสาระหรืองานวัดผล' using errcode = '42501'; end if;
  if exists (select 1 from public.fu_reports where course_id = p_id) or exists (select 1 from public.fu_loads where course_id = p_id) then raise exception 'มีรายงานหรือครูใช้วิชานี้อยู่ ลบไม่ได้' using errcode = '22023'; end if;
  delete from public.fu_courses where id = p_id returning * into c;
  if c.id is null then raise exception 'ไม่พบวิชานี้' using errcode = 'P0002'; end if;
  perform private.acad_log('fu', 'ลบรายวิชา', c.code || ' ' || c.name);
  return jsonb_build_object('ok', true);
end $$;
-- one small read for the bell instead of one per menu
create function public.acad_todo() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ev', public.ev_todo(),
    'fu', (select count(*) from public.fu_reports r where r.status = 'sent' and r.dept = any (private.fu_my_depts())),
    'back', (select count(*) from public.fu_reports r where r.status = 'returned' and r.user_id = auth.uid())) $$;
revoke all on function public.acad_todo() from public, anon; grant execute on function public.acad_todo() to authenticated;
do $do$ declare r record; begin
  for r in select p.oid::regprocedure x, n.nspname s from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.proname like 'fu\_%' and n.nspname in ('public', 'private') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.x);
    if r.s = 'public' then execute format('grant execute on function %s to authenticated', r.x); end if;
  end loop; end $do$;
