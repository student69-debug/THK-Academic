-- a round follows ก่อนเรียน + กลางภาค (part 'mid', as before) or หลังกลางภาค (part 'post').
-- shortcut: a report has two score columns, pre and mid. In a 'post' report (score_type 'post') mid / mid_full / mid_min hold the หลังกลางภาค values; only the score book has a real post column. Add columns when one round must follow three scores.
alter table public.fu_rounds add column part text not null default 'mid' check (part in ('mid', 'post'));
alter table public.fu_criteria add column post_pct numeric check (post_pct >= 1 and post_pct <= 100);
alter table public.fu_reports drop constraint fu_reports_score_type_check, add constraint fu_reports_score_type_check check (score_type in ('pre', 'mid', 'both', 'post'));

create or replace function public.fu_round_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.fu_rounds; o public.fu_rounds; v_id uuid := nullif(p->>'id', '')::uuid; v_part text := nullif(p->>'part', '');
begin
  if auth.uid() is null or not private.acad_menu('fu') then raise exception 'เฉพาะงานวัดผล (ผู้ดูแลเมนูนี้)' using errcode = '42501'; end if;
  if v_part not in ('mid', 'post') then raise exception 'เลือกคะแนนที่ติดตาม' using errcode = '22023'; end if;
  if v_id is null then
    if coalesce(p->>'term', '') !~ '^[12]/25[0-9]{2}$' or coalesce(p->>'no', '') !~ '^[1-9]$' then raise exception 'ภาคเรียนแบบ 2/2569 และครั้งที่ 1–9' using errcode = '22023'; end if;
    insert into public.fu_rounds (term, no, part) values (p->>'term', (p->>'no')::int, coalesce(v_part, 'mid')) on conflict do nothing returning * into r;
    if r.id is null then raise exception 'มีรอบนี้แล้ว' using errcode = '22023'; end if;
    -- the groups' criteria go on from the last round of the same term
    insert into public.fu_criteria (round_id, dept, pre_pct, mid_pct, post_pct, pre_full, mid_full, post_full, final_full, by_name)
      select r.id, c.dept, c.pre_pct, c.mid_pct, c.post_pct, c.pre_full, c.mid_full, c.post_full, c.final_full, c.by_name from public.fu_criteria c where c.round_id = (select x.id from public.fu_rounds x where x.term = r.term and x.id <> r.id order by x.no desc limit 1);
    perform private.acad_log('fu', 'เพิ่มรอบการติดตาม', 'ภาค ' || r.term || ' ครั้งที่ ' || r.no || case when r.part = 'post' then ' · หลังกลางภาค' else ' · ก่อนเรียนและกลางภาค' end, r.id::text);
    return to_jsonb(r);
  end if;
  select * into o from public.fu_rounds where id = v_id for update;
  if not found then raise exception 'ไม่พบรอบนี้' using errcode = 'P0002'; end if;
  if v_part <> o.part and exists (select 1 from public.fu_reports x where x.round_id = v_id and x.kind = 'score') then raise exception 'มีครูทำรายงานคะแนนในรอบนี้แล้ว เปลี่ยนคะแนนที่ติดตามไม่ได้ ให้เพิ่มรอบใหม่' using errcode = '22023'; end if;
  update public.fu_rounds set part = coalesce(v_part, part), ref_date = nullif(p->>'ref_date', '')::date, due = nullif(p->>'due', '')::date, open_score = coalesce((p->>'open_score')::boolean, open_score), open_time = coalesce((p->>'open_time')::boolean, open_time) where id = v_id returning * into r;
  if to_jsonb(r) <> to_jsonb(o) then perform private.acad_log('fu', 'ตั้งค่ารอบการติดตาม', 'ภาค ' || r.term || ' ครั้งที่ ' || r.no || case when r.part = 'post' then ' · หลังกลางภาค' else ' · ก่อนเรียนและกลางภาค' end || ' · คะแนน ' || case when r.open_score then 'เปิด' else 'ปิด' end || ' · เวลาเรียน ' || case when r.open_time then 'เปิด' else 'ปิด' end || ' · กำหนดส่ง ' || coalesce(r.due::text, '-'), v_id::text); end if;
  return to_jsonb(r);
end $$;

drop function public.fu_criteria_set(uuid, text, numeric, numeric, numeric, numeric, numeric, numeric);
create function public.fu_criteria_set(p_round uuid, p_dept text, p_pre numeric, p_mid numeric, p_pre_full numeric default null, p_mid_full numeric default null, p_post_full numeric default null, p_final_full numeric default null, p_post numeric default null) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.fu_manages(p_dept) then raise exception 'เฉพาะหัวหน้ากลุ่มสาระนี้หรืองานวัดผล' using errcode = '42501'; end if;
  if p_pre not between 1 and 100 or p_mid not between 1 and 100 or p_post not between 1 and 100 then raise exception 'เกณฑ์เป็นร้อยละ 1–100' using errcode = '22023'; end if;
  if least(p_pre_full, p_mid_full, p_post_full, p_final_full) <= 0 or greatest(p_pre_full, p_mid_full, p_post_full, p_final_full) > 500 then raise exception 'คะแนนเต็มต้องมากกว่า 0 และไม่เกิน 500' using errcode = '22023'; end if;
  if p_pre_full + p_mid_full + p_post_full + p_final_full <> 100 then raise exception '%: คะแนนเต็ม 4 ช่วงรวมกันได้ % ต้องเป็น 100', p_dept, trim_scale(p_pre_full + p_mid_full + p_post_full + p_final_full) using errcode = '22023'; end if;
  insert into public.fu_criteria (round_id, dept, pre_pct, mid_pct, post_pct, pre_full, mid_full, post_full, final_full, by_name) values (p_round, p_dept, p_pre, p_mid, p_post, p_pre_full, p_mid_full, p_post_full, p_final_full, private.acad_name(auth.uid()))
  on conflict (round_id, dept) do update set pre_pct = excluded.pre_pct, mid_pct = excluded.mid_pct, post_pct = excluded.post_pct, pre_full = excluded.pre_full, mid_full = excluded.mid_full, post_full = excluded.post_full, final_full = excluded.final_full, by_name = excluded.by_name, at = now();
  perform private.acad_log('fu', 'ตั้งเกณฑ์การประกันคะแนน', p_dept || ' · ก่อนเรียน เต็ม ' || coalesce(p_pre_full::text, '-') || ' เกณฑ์ ' || coalesce(p_pre::text, '-') || '% · กลางภาค เต็ม ' || coalesce(p_mid_full::text, '-') || ' เกณฑ์ ' || coalesce(p_mid::text, '-') || '% · หลังกลางภาค เต็ม ' || coalesce(p_post_full::text, '-') || ' เกณฑ์ ' || coalesce(p_post::text, '-') || '% · ปลายภาค เต็ม ' || coalesce(p_final_full::text, '-'), p_round::text);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.fu_criteria_set(uuid, text, numeric, numeric, numeric, numeric, numeric, numeric, numeric) from public, anon;
grant execute on function public.fu_criteria_set(uuid, text, numeric, numeric, numeric, numeric, numeric, numeric, numeric) to authenticated;

create or replace function public.fu_book_scores(p_round uuid, p_course uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select (select coalesce(jsonb_object_agg(m.student_id, case when r.part = 'post' then jsonb_build_object('mid', m.post) else jsonb_build_object('pre', m.pre, 'mid', m.mid) end), '{}') from public.fu_marks m where m.book_id = b.id)
  from public.fu_books b join public.fu_rounds r on r.id = p_round and r.term = b.term where b.user_id = auth.uid() and b.course_id = p_course and private.is_staff() $$;

create or replace function public.fu_book_open(p_term text, p_course uuid) returns uuid language plpgsql security definer set search_path = '' as $$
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
  -- the newest report of each sort: ก่อนเรียน + กลางภาค, and หลังกลางภาค
  for r in select distinct on (v.part) x.id, v.part, x.pre_full, x.mid_full from public.fu_reports x join public.fu_rounds v on v.id = x.round_id and v.term = p_term where x.user_id = auth.uid() and x.course_id = p_course and x.kind = 'score' order by v.part, v.no desc loop
    if r.part = 'post' then update public.fu_books set post_full = r.mid_full where id = v_id; else update public.fu_books set pre_full = r.pre_full, mid_full = r.mid_full where id = v_id; end if;
    insert into public.fu_marks (book_id, student_id, name, grade, room, no, pre, mid, post)
      select v_id, s.id, s.prefix || s.first_name || ' ' || s.last_name, s.grade, s.room, s.no, case when r.part = 'mid' then (f.data->s.id->>'pre')::numeric end, case when r.part = 'mid' then (f.data->s.id->>'mid')::numeric end, case when r.part = 'post' then (f.data->s.id->>'mid')::numeric end
      from public.fu_sheets f join public.students s on s.status = 'studying' and f.data ? s.id where f.report_id = r.id
    on conflict (book_id, student_id) do update set post = coalesce(excluded.post, public.fu_marks.post), pre = coalesce(excluded.pre, public.fu_marks.pre), mid = coalesce(excluded.mid, public.fu_marks.mid);
  end loop;
  perform private.acad_log('fu', 'เปิดสมุดคะแนน', (select btrim(code || ' ' || course) || ' · ' || array_to_string(rooms, ', ') || ' · จากรายงานติดตาม' from public.fu_books where id = v_id), v_id::text);
  return v_id;
end $$;

do $m$ declare s text; x text[]; begin
  s := pg_get_functiondef('public.fu_home(uuid)'::regprocedure);
  if s not like '%''post_full'', c.post_full,%' then raise exception 'home'; end if;
  execute replace(s, '''post_full'', c.post_full,', '''post_pct'', c.post_pct, ''post_full'', c.post_full,');

  s := pg_get_functiondef('public.fu_report_save(jsonb)'::regprocedure);
  s := replace(s, 'v_type <> ''mid''', 'v_type in (''pre'', ''both'')');
  foreach x slice 1 in array array[
    ['v_type := case when num_nonnulls', 'v_type := case when v.part = ''post'' then ''post'' when num_nonnulls'],
    ['v_type not in (''pre'', ''mid'', ''both'')', 'v_type not in (''pre'', ''mid'', ''both'', ''post'')'],
    ['mf := coalesce(k.mid_full,', 'mf := coalesce(case when v_type = ''post'' then k.post_full else k.mid_full end,'],
    ['round(mf * k.mid_pct / 100, 2)', 'round(mf * case when v_type = ''post'' then k.post_pct else k.mid_pct end / 100, 2)'],
    [': คะแนนกลางภาคเกินคะแนนเต็ม', ': คะแนนเกินคะแนนเต็ม'],
    ['credit, rooms, pre_full, mid_full) values (v.term, auth.uid(), v_name, v_dept, c.id, c.code, c.name, c.credit, v_rooms, pf, mf)', 'credit, rooms, pre_full, mid_full, post_full) values (v.term, auth.uid(), v_name, v_dept, c.id, c.code, c.name, c.credit, v_rooms, pf, case when v_type <> ''post'' then mf end, case when v_type = ''post'' then mf end)'],
    ['mid_full = coalesce(excluded.mid_full, public.fu_books.mid_full), updated_at', 'mid_full = coalesce(excluded.mid_full, public.fu_books.mid_full), post_full = coalesce(excluded.post_full, public.fu_books.post_full), updated_at'],
    ['grade, room, no, pre, mid)' || E'\n        select v_book', 'grade, room, no, pre, mid, post)' || E'\n        select v_book'],
    ['(v_sheet->s1.id->>''pre'')::numeric, (v_sheet->s1.id->>''mid'')::numeric from', '(v_sheet->s1.id->>''pre'')::numeric, case when v_type <> ''post'' then (v_sheet->s1.id->>''mid'')::numeric end, case when v_type = ''post'' then (v_sheet->s1.id->>''mid'')::numeric end from'],
    ['mid = case when v_type <> ''pre'' then excluded.mid else public.fu_marks.mid end;', 'mid = case when v_type in (''mid'', ''both'') then excluded.mid else public.fu_marks.mid end, post = case when v_type = ''post'' then excluded.post else public.fu_marks.post end;']
  ] loop
    if (length(s) - length(replace(s, x[1], ''))) / length(x[1]) <> 1 then raise exception 'save: %', x[1]; end if;
    s := replace(s, x[1], x[2]);
  end loop;
  execute s;
end $m$;

insert into public.help_faq (question, answer, keywords)
select 'ติดตามคะแนนหลังกลางภาค TK Follow Up เพิ่มรอบยังไง', 'งานวัดผล (ผู้ดูแลเมนู): TK Follow Up to Success → แท็บ ตั้งค่า → "เพิ่มรอบใหม่" → เลือกคะแนนที่ติดตาม = หลังกลางภาค แล้วเปิดรับ เกณฑ์ของกลุ่มสาระจากรอบก่อนตามมาให้เอง · หัวหน้ากลุ่มสาระตั้งคะแนนเต็มและเกณฑ์ % ของหลังกลางภาคที่แท็บเดียวกัน · ครูเลือกรอบนั้นใน รายงานของฉัน กรอกคะแนนทั้งห้อง ระบบคัดคนที่ไม่ถึงเกณฑ์ให้ · คะแนนที่กรอกไปอยู่ในช่อง หลังกลางภาค ของสมุดคะแนน / ปพ.5 เอง และถ้ากรอกในสมุดไว้แล้ว รายงานก็ดึงไปให้', array['หลังกลางภาค','ติดตามหลังกลางภาค','คะแนนหลังกลางภาค','เพิ่มรอบใหม่','รอบหลังกลางภาค','คะแนนจากรายงาน','ดึงคะแนน']
where not exists (select 1 from public.help_faq where question = 'ติดตามคะแนนหลังกลางภาค TK Follow Up เพิ่มรอบยังไง');
