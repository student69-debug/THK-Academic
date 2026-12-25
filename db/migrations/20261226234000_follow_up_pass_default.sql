-- a subject of 0 credit: everybody passes unless the teacher says มผ. Report score_type 'pass': mid = 0 means มผ (full 1, criterion 1), nothing = ผ. Book: fu_marks.flag 'มผ', nothing = ผ
alter table public.fu_reports drop constraint fu_reports_score_type_check, add constraint fu_reports_score_type_check check (score_type in ('pre', 'mid', 'both', 'post', 'pass'));

create or replace function public.fu_book_scores(p_round uuid, p_course uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select (select coalesce(jsonb_object_agg(m.student_id, case when b.credit = 0 then jsonb_build_object('mid', case when m.flag in ('มผ', 'ร', 'มส.') then 0 end) when r.part = 'post' then jsonb_build_object('mid', m.post) else jsonb_build_object('pre', m.pre, 'mid', m.mid) end), '{}') from public.fu_marks m where m.book_id = b.id)
  from public.fu_books b join public.fu_rounds r on r.id = p_round and r.term = b.term where b.user_id = auth.uid() and b.course_id = p_course and private.is_staff() $$;

do $m$ declare s text; x text[]; begin
  s := pg_get_functiondef('public.fu_report_save(jsonb)'::regprocedure);
  foreach x slice 1 in array array[
    ['v_type := case when v.part = ''post'' then', 'v_type := case when c.credit = 0 then ''pass'' when v.part = ''post'' then'],
    ['''both'', ''post'') then raise exception ''เลือกประเภทคะแนน''', '''both'', ''post'', ''pass'') then raise exception ''เลือกประเภทคะแนน'''],
    ['    if pm > pf or mm > mf then', '    if v_type = ''pass'' then mf := 1; mm := 1; end if;' || E'\n' || '    if pm > pf or mm > mf then'],
    ['v_rooms, pf, case when v_type <> ''post'' then mf end,', 'v_rooms, pf, case when v_type not in (''post'', ''pass'') then mf end,'],
    ['grade, room, no, pre, mid, post)' || E'\n        select v_book', 'grade, room, no, pre, mid, post, flag)' || E'\n        select v_book'],
    ['case when v_type <> ''post'' then (v_sheet->s1.id->>''mid'')::numeric end, case when v_type = ''post'' then (v_sheet->s1.id->>''mid'')::numeric end from', 'case when v_type not in (''post'', ''pass'') then (v_sheet->s1.id->>''mid'')::numeric end, case when v_type = ''post'' then (v_sheet->s1.id->>''mid'')::numeric end, case when v_type = ''pass'' and (v_sheet->s1.id->>''mid'')::numeric = 0 then ''มผ'' end from'],
    ['post = case when v_type = ''post'' then excluded.post else public.fu_marks.post end;', 'post = case when v_type = ''post'' then excluded.post else public.fu_marks.post end, flag = case when v_type = ''pass'' then excluded.flag else public.fu_marks.flag end;']
  ] loop
    if (length(s) - length(replace(s, x[1], ''))) / length(x[1]) <> 1 then raise exception 'save: %', x[1]; end if;
    s := replace(s, x[1], x[2]);
  end loop;
  execute s;

  s := pg_get_functiondef('public.fu_book_open(text,uuid)'::regprocedure);
  foreach x slice 1 in array array[
    ['select distinct on (v.part) x.id, v.part,', 'select distinct on (v.part) x.id, v.part, x.score_type = ''pass'' as pass,'],
    ['    if r.part = ''post'' then update', '    if r.pass then' || E'\n' || '      insert into public.fu_marks (book_id, student_id, name, grade, room, no, flag) select v_id, s.id, s.prefix || s.first_name || '' '' || s.last_name, s.grade, s.room, s.no, ''มผ'' from public.fu_sheets f join public.students s on s.status = ''studying'' and (f.data->s.id->>''mid'')::numeric = 0 where f.report_id = r.id on conflict (book_id, student_id) do update set flag = excluded.flag;' || E'\n' || '      continue;' || E'\n' || '    end if;' || E'\n' || '    if r.part = ''post'' then update']
  ] loop
    if (length(s) - length(replace(s, x[1], ''))) / length(x[1]) <> 1 then raise exception 'open: %', x[1]; end if;
    s := replace(s, x[1], x[2]);
  end loop;
  execute s;
end $m$;

update public.help_faq set answer = 'วิชา 0 หน่วยกิต (เช่น แนะแนว) ทุกคนได้ ผ (ผ่าน) อัตโนมัติ ไม่ต้องกรอกคะแนน · มีคนไม่ผ่าน ให้เลือก มผ (ไม่ผ่าน) เฉพาะคนนั้น ในรายงานของฉัน หรือในสมุดคะแนน / ปพ.5 ก็ได้ อีกที่ได้ผลเดียวกัน · ในรายงาน คนที่ไม่ผ่านไปอยู่ในรายการที่ต้องติดตามให้เอง ถ้าผ่านทุกคนกดส่งรายงานได้เลย · ปกและ Excel เป็นแบบ ผ่าน (คน) ผ่าน (ร้อยละ) ไม่ผ่าน (คน) ไม่ผ่าน (ร้อยละ) ให้เอง · เวลาเรียน 1 ชั่วโมง / สัปดาห์ การติดตามเวลาเรียนเติมคาบทั้งหมด 20 คาบให้ (แก้ได้) · หน่วยกิตดูจากรายวิชา แก้ได้ที่แท็บ ตั้งค่า' where question = 'ปก ปพ.5 วิชาแนะแนว ไม่มีหน่วยกิต ผ่าน ไม่ผ่าน';
