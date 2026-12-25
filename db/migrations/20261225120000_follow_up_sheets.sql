-- every score a teacher typed for a report (the whole room); fu_rows stays = the students to follow only, so no summary changes
create table public.fu_sheets (report_id uuid primary key references public.fu_reports(id) on delete cascade, data jsonb not null check (jsonb_typeof(data) = 'object'));
alter table public.fu_sheets enable row level security;
revoke all on public.fu_sheets from public, anon, authenticated;
create trigger zz_readonly_guard before insert or update or delete on public.fu_sheets for each statement execute function private.readonly_guard();

do $m$ declare s text; procedure_ok int; a text; b text; begin
  s := pg_get_functiondef('public.fu_report_save(jsonb)'::regprocedure);
  a := 'v_n int := 0;';
  if (length(s) - length(replace(s, a, ''))) / length(a) <> 1 then raise exception 'declare'; end if;
  s := replace(s, a, 'v_n int := 0; v_sheet jsonb; q record;');
  a := $q$  if v_send then perform private.acad_log('fu', case v_kind$q$;
  if (length(s) - length(replace(s, a, ''))) / length(a) <> 1 then raise exception 'log'; end if;
  b := $q$  if jsonb_typeof(p->'sheet') = 'object' then
    if (select count(*) from jsonb_object_keys(p->'sheet')) > 1300 then raise exception 'รายชื่อนักเรียนไม่ถูกต้อง' using errcode = '22023'; end if;
    v_sheet := '{}';
    for q in select s1.id, s1.no, s1.grade, s1.room, private.fu_n(e.value, 'pre', 500) pre, private.fu_n(e.value, 'mid', 500) mid, private.fu_n(e.value, 'absent', 400) absent
      from jsonb_each(p->'sheet') e join public.students s1 on s1.id = e.key and s1.status = 'studying' and s1.grade || '/' || s1.room = any (v_rooms) loop
      if q.pre > pf or q.mid > mf then raise exception 'เลขที่ % ห้อง %/%: คะแนนเกินคะแนนเต็ม', q.no, q.grade, q.room using errcode = '22023'; end if;
      if q.absent > v_done then raise exception 'เลขที่ % ห้อง %/%: คาบที่ขาดเกินคาบที่สอนไปแล้ว', q.no, q.grade, q.room using errcode = '22023'; end if;
      if v_send and v_kind = 'score' and (coalesce(v_type <> 'mid' and q.pre < pm, false) or coalesce(v_type <> 'pre' and q.mid < mm, false))
        and not exists (select 1 from public.fu_rows w where w.report_id = v_id and w.student_id = q.id) then raise exception 'เลขที่ % ห้อง %/%: คะแนนไม่ถึงเกณฑ์ แต่ไม่อยู่ในรายการที่ต้องติดตาม', q.no, q.grade, q.room using errcode = '22023'; end if;
      v_sheet := v_sheet || jsonb_build_object(q.id, jsonb_strip_nulls(jsonb_build_object('pre', q.pre, 'mid', q.mid, 'absent', q.absent)));
    end loop;
    insert into public.fu_sheets (report_id, data) values (v_id, v_sheet) on conflict (report_id) do update set data = excluded.data;
  end if;
$q$;
  execute replace(s, a, b || a);

  s := pg_get_functiondef('public.fu_report(uuid)'::regprocedure);
  a := $q$jsonb_build_object('head', private.fu_heads(r.dept),$q$;
  if (length(s) - length(replace(s, a, ''))) / length(a) <> 1 then raise exception 'report'; end if;
  execute replace(s, a, a || $q$ 'sheet', case when r.user_id = auth.uid() then (select f.data from public.fu_sheets f where f.report_id = r.id) end,$q$);
end $m$;
