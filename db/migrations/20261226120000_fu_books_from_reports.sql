-- subjects the teacher already set up in the follow-up reports (score or time, draft too) are listed in the score book tab; the book itself is made when it is first opened
create function private.fu_book_src(p_user uuid, p_term text, p_course uuid default null) returns table (course_id uuid, name text, dept text, code text, course text, credit numeric, rooms text[], updated_at timestamptz) language sql stable security definer set search_path = '' as $$
  select distinct on (r.course_id) r.course_id, r.name, r.dept, r.code, r.course, r.credit,
    (select array_agg(distinct e order by e) from public.fu_reports x join public.fu_rounds w on w.id = x.round_id and w.term = p_term, unnest(x.rooms) e where x.user_id = p_user and x.course_id = r.course_id), r.updated_at
  from public.fu_reports r join public.fu_rounds v on v.id = r.round_id and v.term = p_term
  where r.user_id = p_user and r.course_id is not null and cardinality(r.rooms) > 0 and (p_course is null or r.course_id = p_course) and not exists (select 1 from public.fu_books b where b.term = p_term and b.user_id = p_user and b.course_id = r.course_id)
  order by r.course_id, r.updated_at desc $$;

create or replace function public.fu_books(p_term text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'course_id', b.course_id, 'name', b.name, 'dept', b.dept, 'code', b.code, 'course', b.course, 'credit', b.credit, 'rooms', b.rooms, 'updated_at', b.updated_at, 'mine', b.user_id = auth.uid(),
      'n', (select count(*) from public.students s where s.status = 'studying' and s.grade || '/' || s.room = any (b.rooms)),
      'done', (select count(*) from public.fu_marks m where m.book_id = b.id and m.grade || '/' || m.room = any (b.rooms) and (m.final is not null or m.flag is not null))) order by b.dept, b.name, b.code, b.course), '[]')
    from (select id, course_id, name, dept, code, course, credit, rooms, updated_at, user_id from public.fu_books where term = p_term and (user_id = auth.uid() or private.fu_reads(dept))
      union all select null, x.course_id, x.name, x.dept, x.code, x.course, x.credit, x.rooms, x.updated_at, auth.uid() from private.fu_book_src(auth.uid(), p_term) x) b);
end $$;

create function public.fu_book_open(p_term text, p_course uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; r record;
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  insert into public.fu_books (term, user_id, name, dept, course_id, code, course, credit, rooms) select p_term, auth.uid(), x.name, x.dept, x.course_id, x.code, x.course, x.credit, x.rooms from private.fu_book_src(auth.uid(), p_term, p_course) x
    on conflict (term, user_id, course_id) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.fu_books where term = p_term and user_id = auth.uid() and course_id = p_course;
    if v_id is null then raise exception 'ไม่พบวิชานี้ในรายงานติดตามของคุณ' using errcode = 'P0002'; end if;
    return v_id;
  end if;
  select x.id, x.pre_full, x.mid_full into r from public.fu_reports x join public.fu_rounds v on v.id = x.round_id and v.term = p_term where x.user_id = auth.uid() and x.course_id = p_course and x.kind = 'score' order by v.no desc limit 1;
  if found then
    update public.fu_books set pre_full = r.pre_full, mid_full = r.mid_full where id = v_id;
    insert into public.fu_marks (book_id, student_id, name, grade, room, no, pre, mid)
      select v_id, s.id, s.prefix || s.first_name || ' ' || s.last_name, s.grade, s.room, s.no, (f.data->s.id->>'pre')::numeric, (f.data->s.id->>'mid')::numeric from public.fu_sheets f join public.students s on s.status = 'studying' and f.data ? s.id where f.report_id = r.id;
  end if;
  perform private.acad_log('fu', 'เปิดสมุดคะแนน', (select btrim(code || ' ' || course) || ' · ' || array_to_string(rooms, ', ') || ' · จากรายงานติดตาม' from public.fu_books where id = v_id), v_id::text);
  return v_id;
end $$;
revoke all on function private.fu_book_src(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.fu_book_open(text, uuid) from public, anon;
grant execute on function public.fu_book_open(text, uuid) to authenticated;

update public.help_faq set answer = replace(answer, '"เปิดสมุดคะแนนวิชาใหม่" เลือกวิชาและห้อง (1 เล่ม = 1 วิชา รวมทุกห้อง)', 'วิชาที่ตั้งไว้ในรายงานติดตาม (คะแนน / เวลาเรียน) ขึ้นมาให้เองพร้อมห้อง กด "เปิด" ได้เลย · วิชาอื่นกด "เปิดสมุดคะแนนวิชาอื่น" แล้วเลือกวิชาและห้อง (1 เล่ม = 1 วิชา รวมทุกห้อง)'), keywords = keywords || array['ดึงวิชา','วิชาจากรายงาน','เปิดสมุดคะแนน'] where question = 'สมุดคะแนน ปพ.5 เก็บคะแนนทั้งภาคเรียน ตัดเกรด ใช้ยังไง';
