-- the teacher's score book of one subject for the whole term (ปพ.5). The follow-up report reads and writes the same ก่อนเรียน / กลางภาค scores.
create table public.fu_books (
  id uuid primary key default gen_random_uuid(), term text not null check (term ~ '^[12]/25[0-9]{2}$'), user_id uuid not null, name text not null, dept text,
  course_id uuid not null references public.fu_courses(id), code text not null, course text not null, credit numeric(3,1) not null,
  rooms text[] not null check (cardinality(rooms) between 1 and 30),
  pre_full numeric(6,2), mid_full numeric(6,2), post_full numeric(6,2), final_full numeric(6,2),   -- used only where the group has set nothing
  updated_at timestamptz not null default now(), unique (term, user_id, course_id));
create index fu_books_dept on public.fu_books (term, dept);
create index fu_books_course on public.fu_books (course_id);
create table public.fu_marks (
  book_id uuid not null references public.fu_books(id) on delete cascade, student_id text not null, name text not null, grade int not null, room int not null, no int,
  pre numeric(6,2), mid numeric(6,2), post numeric(6,2), final numeric(6,2), transfer numeric(6,2), flag text check (flag in ('ร', 'มส.')), note text check (length(note) <= 100), primary key (book_id, student_id));
do $g$ declare t text; begin
  foreach t in array array['fu_books', 'fu_marks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('create trigger zz_readonly_guard before insert or update or delete on public.%I for each statement execute function private.readonly_guard()', t);
  end loop;
end $g$;

alter table public.fu_criteria add column post_full numeric(6,2) check (post_full > 0 and post_full <= 500), add column final_full numeric(6,2) check (final_full > 0 and final_full <= 500);
drop function public.fu_criteria_set(uuid, text, numeric, numeric, numeric, numeric);
create function public.fu_criteria_set(p_round uuid, p_dept text, p_pre numeric, p_mid numeric, p_pre_full numeric default null, p_mid_full numeric default null, p_post_full numeric default null, p_final_full numeric default null) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.fu_manages(p_dept) then raise exception 'เฉพาะหัวหน้ากลุ่มสาระนี้หรืองานวัดผล' using errcode = '42501'; end if;
  if p_pre not between 1 and 100 or p_mid not between 1 and 100 then raise exception 'เกณฑ์เป็นร้อยละ 1–100' using errcode = '22023'; end if;
  if least(p_pre_full, p_mid_full, p_post_full, p_final_full) <= 0 or greatest(p_pre_full, p_mid_full, p_post_full, p_final_full) > 500 then raise exception 'คะแนนเต็มต้องมากกว่า 0 และไม่เกิน 500' using errcode = '22023'; end if;
  if p_pre_full + p_mid_full + p_post_full + p_final_full <> 100 then raise exception '%: คะแนนเต็ม 4 ช่วงรวมกันได้ % ต้องเป็น 100', p_dept, trim_scale(p_pre_full + p_mid_full + p_post_full + p_final_full) using errcode = '22023'; end if;
  insert into public.fu_criteria (round_id, dept, pre_pct, mid_pct, pre_full, mid_full, post_full, final_full, by_name) values (p_round, p_dept, p_pre, p_mid, p_pre_full, p_mid_full, p_post_full, p_final_full, private.acad_name(auth.uid()))
  on conflict (round_id, dept) do update set pre_pct = excluded.pre_pct, mid_pct = excluded.mid_pct, pre_full = excluded.pre_full, mid_full = excluded.mid_full, post_full = excluded.post_full, final_full = excluded.final_full, by_name = excluded.by_name, at = now();
  perform private.acad_log('fu', 'ตั้งเกณฑ์การประกันคะแนน', p_dept || ' · ก่อนเรียน เต็ม ' || coalesce(p_pre_full::text, '-') || ' เกณฑ์ ' || coalesce(p_pre::text, '-') || '% · กลางภาค เต็ม ' || coalesce(p_mid_full::text, '-') || ' เกณฑ์ ' || coalesce(p_mid::text, '-') || '% · หลังกลางภาค เต็ม ' || coalesce(p_post_full::text, '-') || ' · ปลายภาค เต็ม ' || coalesce(p_final_full::text, '-'), p_round::text);
  return jsonb_build_object('ok', true);
end $$;

-- the full scores in force: what the group set (its newest round of the term), else what the teacher typed in the book
create function private.fu_full(b public.fu_books) returns jsonb language sql stable security definer set search_path = '' as $$
  with c as (select c.* from public.fu_criteria c join public.fu_rounds r on r.id = c.round_id where r.term = b.term and c.dept = b.dept order by r.no desc limit 1)
  select jsonb_build_object('pre', coalesce((select pre_full from c), b.pre_full), 'mid', coalesce((select mid_full from c), b.mid_full), 'post', coalesce((select post_full from c), b.post_full), 'final', coalesce((select final_full from c), b.final_full),
    'set', jsonb_build_object('pre', (select pre_full from c) is not null, 'mid', (select mid_full from c) is not null, 'post', (select post_full from c) is not null, 'final', (select final_full from c) is not null)) $$;

create function public.fu_books(p_term text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'dept', b.dept, 'code', b.code, 'course', b.course, 'credit', b.credit, 'rooms', b.rooms, 'updated_at', b.updated_at, 'mine', b.user_id = auth.uid(),
      'n', (select count(*) from public.students s where s.status = 'studying' and s.grade || '/' || s.room = any (b.rooms)),
      'done', (select count(*) from public.fu_marks m where m.book_id = b.id and m.grade || '/' || m.room = any (b.rooms) and (m.final is not null or m.flag is not null))) order by b.dept, b.name, b.code, b.course), '[]')
    from public.fu_books b where b.term = p_term and (b.user_id = auth.uid() or private.fu_reads(b.dept)));
end $$;

create function public.fu_book(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare b public.fu_books;
begin
  select * into b from public.fu_books where id = p_id;
  if not found or not coalesce(private.is_staff(), false) or not (b.user_id = auth.uid() or private.fu_reads(b.dept)) then raise exception 'ไม่พบสมุดคะแนนนี้' using errcode = 'P0002'; end if;
  return (to_jsonb(b) - array['user_id', 'pre_full', 'mid_full', 'post_full', 'final_full']) || jsonb_build_object('mine', b.user_id = auth.uid(), 'full', private.fu_full(b), 'head', private.fu_heads(b.dept),
    'students', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.prefix || s.first_name || ' ' || s.last_name, 'grade', s.grade, 'room', s.room, 'no', s.no,
        'pre', m.pre, 'mid', m.mid, 'post', m.post, 'final', m.final, 'transfer', m.transfer, 'flag', m.flag, 'note', m.note) order by s.grade, s.room, s.no nulls last, s.id), '[]')
      from public.students s left join public.fu_marks m on m.book_id = b.id and m.student_id = s.id where s.status = 'studying' and s.grade || '/' || s.room = any (b.rooms)));
end $$;

create function public.fu_book_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare b public.fu_books; c public.fu_courses; v_id uuid := nullif(p->>'id', '')::uuid; v_term text; v_rooms text[]; f jsonb; q record;
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  if v_id is not null then
    select * into b from public.fu_books where id = v_id and user_id = auth.uid() for update;
    if not found then raise exception 'แก้ได้เฉพาะสมุดคะแนนของตัวเอง' using errcode = '42501'; end if;
    if (p->>'seen')::timestamptz is distinct from b.updated_at then raise exception 'สมุดคะแนนนี้ถูกแก้จากอีกหน้าต่างหรืออีกเครื่อง โหลดหน้าใหม่ก่อน' using errcode = 'PT409'; end if;
    v_term := b.term;
  else
    v_term := p->>'term'; if not exists (select 1 from public.fu_rounds where term = v_term) then raise exception 'ไม่พบภาคเรียนนี้' using errcode = 'P0002'; end if;
  end if;
  if v_id is null or p ? 'rooms' then
    select * into c from public.fu_courses where id = nullif(p->>'course', '')::uuid;
    if not found then raise exception 'เลือกรายวิชา' using errcode = '22023'; end if;
    v_rooms := array(select distinct e from jsonb_array_elements_text(case when jsonb_typeof(p->'rooms') = 'array' then p->'rooms' else '[]' end) e order by e);
    if cardinality(v_rooms) not between 1 and 30 then raise exception 'เลือกห้องที่สอนอย่างน้อย 1 ห้อง' using errcode = '22023'; end if;
    if exists (select 1 from unnest(v_rooms) e where e <> all (coalesce(b.rooms, '{}')) and e not in (select t.room from private.fu_teach(v_term) t where t.user_id = auth.uid())) then raise exception 'เลือกได้เฉพาะห้องที่คุณสอน' using errcode = '42501'; end if;
    begin
      if v_id is null then
        insert into public.fu_books (term, user_id, name, dept, course_id, code, course, credit, rooms) values (v_term, auth.uid(), private.acad_name(auth.uid()), (select dept from public.ss_people where user_id = auth.uid()), c.id, c.code, c.name, c.credit, v_rooms) returning * into b;
        perform private.acad_log('fu', 'เปิดสมุดคะแนน', btrim(c.code || ' ' || c.name) || ' · ' || array_to_string(v_rooms, ', '), b.id::text);
      else
        update public.fu_books set course_id = c.id, code = c.code, course = c.name, credit = c.credit, rooms = v_rooms where id = v_id returning * into b;
      end if;
    exception when unique_violation then raise exception 'มีสมุดคะแนนของวิชานี้แล้ว เปิดเล่มเดิมแล้วเพิ่มห้องได้' using errcode = '22023'; end;
  end if;
  if p ? 'full' then
    update public.fu_books set pre_full = private.fu_n(p->'full', 'pre', 500), mid_full = private.fu_n(p->'full', 'mid', 500), post_full = private.fu_n(p->'full', 'post', 500), final_full = private.fu_n(p->'full', 'final', 500) where id = b.id returning * into b;
  end if;
  if jsonb_typeof(p->'rows') = 'array' then
    if jsonb_array_length(p->'rows') > 1300 then raise exception 'รายชื่อนักเรียนไม่ถูกต้อง' using errcode = '22023'; end if;
    f := private.fu_full(b);
    for q in select s.id, s.no, s.grade, s.room, s.prefix || s.first_name || ' ' || s.last_name nm, private.fu_n(e, 'pre', 500) pre, private.fu_n(e, 'mid', 500) mid, private.fu_n(e, 'post', 500) post, private.fu_n(e, 'final', 500) fin, private.fu_n(e, 'transfer', 100) tr, nullif(e->>'flag', '') flag, nullif(btrim(coalesce(e->>'note', '')), '') note
      from jsonb_array_elements(p->'rows') e join public.students s on s.id = e->>'s' and s.status = 'studying' and s.grade || '/' || s.room = any (b.rooms) loop
      if q.pre > (f->>'pre')::numeric or q.mid > (f->>'mid')::numeric or q.post > (f->>'post')::numeric or q.fin > (f->>'final')::numeric then raise exception 'เลขที่ % ห้อง %/%: คะแนนเกินคะแนนเต็ม', q.no, q.grade, q.room using errcode = '22023'; end if;
      if q.flag not in ('ร', 'มส.') or length(q.note) > 100 then raise exception 'เลขที่ % ห้อง %/%: ผลหรือหมายเหตุไม่ถูกต้อง', q.no, q.grade, q.room using errcode = '22023'; end if;
      insert into public.fu_marks (book_id, student_id, name, grade, room, no, pre, mid, post, final, transfer, flag, note) values (b.id, q.id, q.nm, q.grade, q.room, q.no, q.pre, q.mid, q.post, q.fin, q.tr, q.flag, q.note)
      on conflict (book_id, student_id) do update set name = excluded.name, grade = excluded.grade, room = excluded.room, no = excluded.no, pre = excluded.pre, mid = excluded.mid, post = excluded.post, final = excluded.final, transfer = excluded.transfer, flag = excluded.flag, note = excluded.note;
    end loop;
  end if;
  update public.fu_books set updated_at = clock_timestamp() where id = b.id;
  return public.fu_book(b.id);
end $$;

create function public.fu_book_delete(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare b public.fu_books; n int;
begin
  select * into b from public.fu_books where id = p_id and user_id = auth.uid() for update;
  if not found or not coalesce(private.is_staff(), false) then raise exception 'ลบได้เฉพาะสมุดคะแนนของตัวเอง' using errcode = '42501'; end if;
  select count(*) into n from public.fu_marks where book_id = p_id and coalesce(pre, mid, post, final, transfer) is not null;
  delete from public.fu_books where id = p_id;
  perform private.acad_log('fu', 'ลบสมุดคะแนน', btrim(b.code || ' ' || b.course) || ' · ' || array_to_string(b.rooms, ', ') || ' · มีคะแนน ' || n || ' คน');
  return jsonb_build_object('ok', true);
end $$;

-- ก่อนเรียน / กลางภาค of my book for one subject: { student: { pre, mid } }, null = no book yet
create function public.fu_book_scores(p_round uuid, p_course uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select (select coalesce(jsonb_object_agg(m.student_id, jsonb_build_object('pre', m.pre, 'mid', m.mid)), '{}') from public.fu_marks m where m.book_id = b.id)
  from public.fu_books b join public.fu_rounds r on r.id = p_round and r.term = b.term where b.user_id = auth.uid() and b.course_id = p_course and private.is_staff() $$;

do $m$ declare s text; a text; f text; begin
  foreach f in array array['public.fu_criteria_set(uuid,text,numeric,numeric,numeric,numeric,numeric,numeric)', 'public.fu_books(text)', 'public.fu_book(uuid)', 'public.fu_book_save(jsonb)', 'public.fu_book_delete(uuid)', 'public.fu_book_scores(uuid,uuid)'] loop
    execute 'revoke all on function ' || f || ' from public, anon'; execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
  revoke all on function private.fu_full(public.fu_books) from public, anon, authenticated;

  s := pg_get_functiondef('public.fu_home(uuid)'::regprocedure); a := $q$'mid_full', c.mid_full)$q$;
  if (length(s) - length(replace(s, a, ''))) / length(a) <> 1 then raise exception 'home'; end if;
  execute replace(s, a, $q$'mid_full', c.mid_full, 'post_full', c.post_full, 'final_full', c.final_full)$q$);

  s := pg_get_functiondef('public.fu_report(uuid)'::regprocedure); a := $q$jsonb_build_object('head', private.fu_heads(r.dept),$q$;
  if (length(s) - length(replace(s, a, ''))) / length(a) <> 1 then raise exception 'report'; end if;
  execute replace(s, a, a || $q$ 'book', case when r.user_id = auth.uid() and r.kind = 'score' then public.fu_book_scores(r.round_id, r.course_id) end,$q$);

  s := pg_get_functiondef('public.fu_report_save(jsonb)'::regprocedure); a := 'v_sheet jsonb; q record;';
  if (length(s) - length(replace(s, a, ''))) / length(a) <> 1 then raise exception 'declare'; end if;
  s := replace(s, a, a || ' v_book uuid;');
  a := $q$on conflict (report_id) do update set data = excluded.data;
$q$;
  if (length(s) - length(replace(s, a, ''))) / length(a) <> 1 then raise exception 'sheet'; end if;
  execute replace(s, a, a || $q$    if v_kind = 'score' and coalesce((p->>'book')::boolean, false) then   -- the page has shown the book's scores: what it sends now is the newest
      insert into public.fu_books (term, user_id, name, dept, course_id, code, course, credit, rooms, pre_full, mid_full) values (v.term, auth.uid(), v_name, v_dept, c.id, c.code, c.name, c.credit, v_rooms, pf, mf)
      on conflict (term, user_id, course_id) do update set rooms = array(select distinct e from unnest(public.fu_books.rooms || excluded.rooms) e order by e), pre_full = coalesce(excluded.pre_full, public.fu_books.pre_full), mid_full = coalesce(excluded.mid_full, public.fu_books.mid_full), updated_at = clock_timestamp() returning id into v_book;
      insert into public.fu_marks (book_id, student_id, name, grade, room, no, pre, mid)
        select v_book, s1.id, s1.prefix || s1.first_name || ' ' || s1.last_name, s1.grade, s1.room, s1.no, (v_sheet->s1.id->>'pre')::numeric, (v_sheet->s1.id->>'mid')::numeric from public.students s1 where s1.status = 'studying' and s1.grade || '/' || s1.room = any (v_rooms)
      on conflict (book_id, student_id) do update set pre = case when v_type <> 'mid' then excluded.pre else public.fu_marks.pre end, mid = case when v_type <> 'pre' then excluded.mid else public.fu_marks.mid end;
    end if;
$q$);
end $m$;

-- scores already typed in follow-up reports
insert into public.fu_books (term, user_id, name, dept, course_id, code, course, credit, rooms, pre_full, mid_full)
  select distinct on (v.term, r.user_id, r.course_id) v.term, r.user_id, r.name, r.dept, r.course_id, r.code, r.course, r.credit, r.rooms, r.pre_full, r.mid_full from public.fu_reports r join public.fu_rounds v on v.id = r.round_id join public.fu_sheets f on f.report_id = r.id where r.kind = 'score' order by v.term, r.user_id, r.course_id, v.no desc;
insert into public.fu_marks (book_id, student_id, name, grade, room, no, pre, mid)
  select b.id, s.id, s.prefix || s.first_name || ' ' || s.last_name, s.grade, s.room, s.no, (f.data->s.id->>'pre')::numeric, (f.data->s.id->>'mid')::numeric
  from public.fu_books b join lateral (select r.id from public.fu_reports r join public.fu_rounds v on v.id = r.round_id and v.term = b.term where r.kind = 'score' and r.user_id = b.user_id and r.course_id = b.course_id order by v.no desc limit 1) r on true
  join public.fu_sheets f on f.report_id = r.id join public.students s on s.status = 'studying' and f.data ? s.id;
