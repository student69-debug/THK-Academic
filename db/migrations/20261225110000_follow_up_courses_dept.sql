-- subjects: group + type, a code may be missing (the school's list has none for some), the same code may carry two names
alter table public.fu_courses add column dept text check (length(dept) between 2 and 60), add column kind text check (kind in ('พื้นฐาน', 'เพิ่มเติม', 'เลือกเสรี'));
alter table public.fu_courses drop constraint fu_courses_code_key, drop constraint fu_courses_code_check, drop constraint fu_courses_credit_check;
alter table public.fu_courses add constraint fu_courses_code_check check (code = '' or code ~ '^[ก-ฮA-Z]{1,3}[0-9]{5}$'), add constraint fu_courses_credit_check check (credit between 0 and 9);
create unique index fu_courses_one on public.fu_courses (code, name, coalesce(dept, ''));

do $m$ declare s text := pg_get_functiondef('public.fu_home(uuid)'::regprocedure); a text := $q$'credit', c.credit) order by c.code)$q$; begin
  if (length(s) - length(replace(s, a, ''))) / length(a) <> 1 then raise exception 'fu_home changed'; end if;
  execute replace(s, a, $q$'credit', c.credit, 'dept', c.dept, 'kind', c.kind) order by c.dept nulls last, c.code = '', c.code, c.name)$q$);
end $m$;

drop function public.fu_course_save(text, text, numeric);
create function public.fu_course_save(p_code text, p_name text, p_credit numeric, p_id uuid default null, p_dept text default null, p_kind text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_code text := upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g')); v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_dept text := nullif(btrim(coalesce(p_dept, '')), ''); v_kind text := nullif(p_kind, ''); c public.fu_courses; o public.fu_courses;
begin
  if not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  if p_id is not null then
    select * into o from public.fu_courses where id = p_id for update;
    if not found then raise exception 'ไม่พบวิชานี้' using errcode = 'P0002'; end if;
    if not (private.acad_menu('fu') or o.by_user is not distinct from auth.uid() or coalesce(o.dept = any (private.fu_my_depts()), false)) then raise exception 'แก้ได้เฉพาะงานวัดผล หัวหน้ากลุ่มสาระ หรือผู้เพิ่มวิชานี้' using errcode = '42501'; end if;
  end if;
  if v_code !~ '^[ก-ฮA-Z]{1,3}[0-9]{5}$' and not (v_code = '' and p_id is not null and o.code = '') then raise exception 'รหัสวิชาต้องเป็นตัวอักษรตามด้วยเลข 5 หลัก เช่น ค31102' using errcode = '22023'; end if;
  if length(v_name) not between 2 and 120 then raise exception 'ใส่ชื่อวิชา' using errcode = '22023'; end if;
  if p_credit is null or p_credit not between 0 and 9 or p_credit * 2 <> trunc(p_credit * 2) then raise exception 'หน่วยกิตต้องเป็น 0, 0.5, 1.0, 1.5 …' using errcode = '22023'; end if;
  if v_dept is not null and not exists (select 1 from public.ss_people where dept = v_dept) then raise exception 'ไม่พบกลุ่มสาระนี้' using errcode = '22023'; end if;
  if v_kind is not null and v_kind not in ('พื้นฐาน', 'เพิ่มเติม', 'เลือกเสรี') then raise exception 'ประเภทวิชาไม่ถูกต้อง' using errcode = '22023'; end if;
  if p_id is not null then
    if exists (select 1 from public.fu_courses x where x.id <> p_id and x.code = v_code and x.name = v_name and coalesce(x.dept, '') = coalesce(v_dept, o.dept, '')) then raise exception 'มีวิชานี้อยู่แล้ว' using errcode = '22023'; end if;
    update public.fu_courses set code = v_code, name = v_name, credit = p_credit, dept = coalesce(v_dept, dept), kind = coalesce(v_kind, kind) where id = p_id returning * into c;
    update public.fu_reports set code = c.code, course = c.name where course_id = c.id and (code, course) is distinct from (c.code, c.name);   -- a code filled in later reaches the reports already made
    perform private.acad_log('fu', 'แก้รายวิชา', btrim(o.code || ' ' || o.name) || ' → ' || btrim(c.code || ' ' || c.name) || ' · ' || p_credit);
  else
    select * into c from public.fu_courses where code = v_code order by name = v_name desc, at limit 1;
    if not found then
      insert into public.fu_courses (code, name, credit, dept, kind, by_user, by_name) values (v_code, v_name, p_credit, coalesce(v_dept, (select dept from public.ss_people where user_id = auth.uid())), v_kind, auth.uid(), private.acad_name(auth.uid())) returning * into c;
      perform private.acad_log('fu', 'เพิ่มรายวิชา', v_code || ' ' || v_name || ' · ' || p_credit);
    end if;
  end if;
  return jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'credit', c.credit, 'dept', c.dept, 'kind', c.kind);
end $$;
revoke all on function public.fu_course_save(text, text, numeric, uuid, text, text) from public, anon;
grant execute on function public.fu_course_save(text, text, numeric, uuid, text, text) to authenticated;
