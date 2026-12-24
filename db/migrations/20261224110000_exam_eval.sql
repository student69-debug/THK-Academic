-- ประเมินการจัดสอบ (owner, 24 Dec 2026, form from งานวัดผล). Design: docs/superpowers/specs/2026-12-24-exam-evaluation-design.md
-- ANONYMOUS (owner chose ก): ev_answers has no user and no time; who answered is in ev_links, which no screen and no RPC joins to the answers except the person's own.
-- The tables have RLS on, no policy and no grant: everything goes through the functions below. Results only from 3 answers up.
create table public.ev_forms (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 3 and 200),
  subtitle text not null default '' check (length(subtitle) <= 300),
  intro text not null default '' check (length(intro) <= 2000),
  form jsonb not null check (jsonb_typeof(form) = 'object'),
  open boolean not null default false,
  due date,
  notified_at timestamptz,
  by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create table public.ev_answers (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.ev_forms(id) on delete cascade,
  statuses text[] not null,
  dept text not null,
  scores int[] not null,
  problems text[] not null default '{}',
  problem_note text,
  texts text[] not null default '{}');
create index ev_answers_form on public.ev_answers (form_id);
create table public.ev_links (
  form_id uuid not null references public.ev_forms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  answer_id uuid not null,
  primary key (form_id, user_id));
create index ev_links_user on public.ev_links (user_id);
alter table public.ev_forms enable row level security;
alter table public.ev_answers enable row level security;
alter table public.ev_links enable row level security;
revoke all on public.ev_forms, public.ev_answers, public.ev_links from public, anon, authenticated;
create trigger zz_readonly_guard before insert or update or delete on public.ev_forms for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.ev_answers for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.ev_links for each statement execute function private.readonly_guard();

-- shared lists: menu key, notices, executives may answer (ผู้บริหาร is a status on the form)
do $do$
declare d text; n text;
begin
  alter table public.acad_menu_admins drop constraint acad_menu_admins_menu_check;
  alter table public.acad_menu_admins add constraint acad_menu_admins_menu_check check (menu = any (array['sv','lp','rs','tt','sub','ol','mx','news','ev']));
  alter table public.acad_history drop constraint acad_history_menu_check;
  alter table public.acad_history add constraint acad_history_menu_check check (menu = any (array['sv','lp','tt','sub','admins','ol','home','news','cal','mx','rs','ev']));
  d := replace(pg_get_functiondef('public.acad_menu_admin_set(text,uuid,boolean)'::regprocedure), chr(13), '');
  n := replace(d, 'when ''rs'' then ''วิจัยในชั้นเรียน''', 'when ''rs'' then ''วิจัยในชั้นเรียน'' when ''ev'' then ''ประเมินการจัดสอบ''');
  if n = d then raise exception 'menu label'; end if; execute n;
  select replace(pg_get_functiondef(p.oid), chr(13), '') into d from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'private' and p.proname = 'push_notify';
  n := replace(d, '(sv|tt|sub|lp|rs|admins|', '(sv|tt|sub|lp|rs|ev|admins|');
  if n = d then raise exception 'push route'; end if; execute n;
  select replace(pg_get_functiondef(p.oid), chr(13), '') into d from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'private' and p.proname = 'readonly_guard';
  n := replace(d, '''acad_news'', ''acad_events'')', '''acad_news'', ''acad_events'', ''ev_answers'', ''ev_links'')');
  if n = d then raise exception 'guard'; end if; execute n;
end $do$;

create function private.ev_reader() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.acad_menu('ev') or private.my_role() = 'executive', false) $$;
-- number of scored items in a form
create function private.ev_items(p_form jsonb) returns int language sql immutable set search_path = '' as $$
  select coalesce(sum(jsonb_array_length(s->'items')), 0)::int from jsonb_array_elements(p_form->'sides') s $$;
create function private.ev_is_open(f public.ev_forms) returns boolean language sql stable set search_path = '' as $$
  select f.open and (f.due is null or f.due >= (now() at time zone 'Asia/Bangkok')::date) $$;
-- a list of short texts: 0..p_max of them, each 1..300 characters, no repeats
create function private.ev_texts_ok(p jsonb, p_min int, p_max int) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(p) = 'array' and jsonb_array_length(p) between p_min and p_max
    and not exists (select 1 from jsonb_array_elements(p) x where jsonb_typeof(x) <> 'string' or length(btrim(x #>> '{}')) not between 1 and 300)
    and (select count(distinct x #>> '{}') from jsonb_array_elements(p) x) = jsonb_array_length(p), false) $$;

-- forms for the page: everyone sees the open ones and those they answered; menu admins / executives all of them with the number of answers
create function public.ev_list() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'title', f.title, 'subtitle', f.subtitle, 'intro', f.intro, 'form', f.form, 'open', f.open, 'due', f.due,
           'now', private.ev_is_open(f), 'done', exists (select 1 from public.ev_links l where l.form_id = f.id and l.user_id = auth.uid()),
           'n', case when private.ev_reader() then (select count(*) from public.ev_answers a where a.form_id = f.id) end,
           'notified_at', case when private.ev_reader() then f.notified_at end) order by f.created_at desc), '[]'::jsonb)
    from public.ev_forms f
   where coalesce(private.is_staff(), false) and (private.ev_is_open(f) or private.ev_reader() or exists (select 1 from public.ev_links l where l.form_id = f.id and l.user_id = auth.uid())) $$;
-- bell: open forms this person has not answered
create function public.ev_todo() returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.ev_forms f where coalesce(private.is_staff(), false) and private.ev_is_open(f)
     and not exists (select 1 from public.ev_links l where l.form_id = f.id and l.user_id = auth.uid()) $$;
-- the caller's own answer only
create function public.ev_mine(p_form uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('statuses', a.statuses, 'dept', a.dept, 'scores', a.scores, 'problems', a.problems, 'problem_note', a.problem_note, 'texts', a.texts)
    from public.ev_links l join public.ev_answers a on a.id = l.answer_id where l.form_id = p_form and l.user_id = auth.uid() and coalesce(private.is_staff(), false) $$;

create function public.ev_answer_save(p_form uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare f public.ev_forms; v_id uuid := gen_random_uuid(); v_st text[]; v_pr text[]; v_sc int[]; v_tx text[]; v_new boolean;
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  select * into f from public.ev_forms where id = p_form for share;
  if not found or not private.ev_is_open(f) then raise exception 'แบบประเมินนี้ปิดรับแล้ว' using errcode = '22023'; end if;
  if not private.ev_texts_ok(p->'statuses', 1, 20) or not (f.form->'statuses') @> (p->'statuses') then raise exception 'เลือกสถานะผู้ตอบอย่างน้อย 1 ข้อ' using errcode = '22023'; end if;
  if jsonb_typeof(p->'dept') is distinct from 'string' or not (f.form->'depts') @> jsonb_build_array(p->'dept') then raise exception 'เลือกกลุ่มสาระ / หน่วยงาน' using errcode = '22023'; end if;
  if jsonb_typeof(p->'scores') is distinct from 'array' or jsonb_array_length(p->'scores') <> private.ev_items(f.form)
     or exists (select 1 from jsonb_array_elements(p->'scores') x where x #>> '{}' is null or x #>> '{}' !~ '^[1-5]$') then raise exception 'ให้คะแนนให้ครบทุกข้อ' using errcode = '22023'; end if;
  if not private.ev_texts_ok(p->'problems', 1, 40) or not (f.form->'problems') @> (p->'problems') then raise exception 'ตอนที่ 3 เลือกอย่างน้อย 1 ข้อ (ถ้าไม่มีให้เลือก ไม่พบปัญหา)' using errcode = '22023'; end if;
  if (p->'problems') @> jsonb_build_array(f.form->'none') and jsonb_array_length(p->'problems') > 1 then raise exception 'เลือก "ไม่พบปัญหา" แล้ว เลือกข้ออื่นไม่ได้' using errcode = '22023'; end if;
  if jsonb_typeof(p->'texts') is distinct from 'array' or jsonb_array_length(p->'texts') <> jsonb_array_length(f.form->'texts')
     or exists (select 1 from jsonb_array_elements(p->'texts') x where jsonb_typeof(x) <> 'string' or length(x #>> '{}') > 1000) or length(coalesce(p->>'problem_note', '')) > 1000 then
    raise exception 'ข้อความยาวเกิน 1000 ตัวอักษร' using errcode = '22023'; end if;
  v_st := array(select x from jsonb_array_elements_text(p->'statuses') x);
  v_pr := array(select x from jsonb_array_elements_text(p->'problems') x);
  v_sc := array(select x::int from jsonb_array_elements_text(p->'scores') with ordinality z(x, i) order by i);
  v_tx := array(select btrim(x) from jsonb_array_elements_text(p->'texts') with ordinality z(x, i) order by i);
  insert into public.ev_links (form_id, user_id, answer_id) values (p_form, auth.uid(), v_id) on conflict do nothing;
  v_new := found;
  if v_new then
    insert into public.ev_answers (id, form_id, statuses, dept, scores, problems, problem_note, texts)
    values (v_id, p_form, v_st, p->>'dept', v_sc, v_pr, nullif(btrim(coalesce(p->>'problem_note', '')), ''), v_tx);
  else
    update public.ev_answers a set statuses = v_st, dept = p->>'dept', scores = v_sc, problems = v_pr, problem_note = nullif(btrim(coalesce(p->>'problem_note', '')), ''), texts = v_tx
     where a.id = (select l.answer_id from public.ev_links l where l.form_id = p_form and l.user_id = auth.uid());
  end if;
  return jsonb_build_object('ok', true, 'new', v_new);
end $$;

-- totals only. counts[i] = how many gave 1,2,3,4,5 to item i. Fewer than 3 answers (also after a filter) = hidden. Texts sorted by themselves, so nothing shows which came together
create function public.ev_summary(p_form uuid, p_status text default null, p_dept text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare f public.ev_forms; n int; v_all int; r jsonb;
begin
  if auth.uid() is null or not private.ev_reader() then raise exception 'เฉพาะผู้ดูแลเมนูนี้และผู้บริหาร' using errcode = '42501'; end if;
  select * into f from public.ev_forms where id = p_form;
  if not found then raise exception 'ไม่พบแบบประเมินนี้' using errcode = 'P0002'; end if;
  select count(*), count(*) filter (where (p_status is null or p_status = any (a.statuses)) and (p_dept is null or a.dept = p_dept)) into v_all, n from public.ev_answers a where a.form_id = p_form;
  if n < 3 then return jsonb_build_object('all', v_all, 'n', case when p_status is null and p_dept is null then n end, 'hidden', true); end if;
  with x as materialized (select a.* from public.ev_answers a where a.form_id = p_form and (p_status is null or p_status = any (a.statuses)) and (p_dept is null or a.dept = p_dept))
  select jsonb_build_object('all', v_all, 'n', n, 'hidden', false,
    'counts', (select jsonb_agg(c order by i) from (select i, jsonb_build_array(count(*) filter (where x.scores[i] = 1), count(*) filter (where x.scores[i] = 2), count(*) filter (where x.scores[i] = 3),
                 count(*) filter (where x.scores[i] = 4), count(*) filter (where x.scores[i] = 5)) c from x cross join generate_series(1, private.ev_items(f.form)) i group by i) z),
    'problems', (select coalesce(jsonb_object_agg(k, c), '{}') from (select k, count(*) c from x cross join unnest(x.problems) k group by k) z),
    'statuses', (select coalesce(jsonb_object_agg(k, c), '{}') from (select k, count(*) c from x cross join unnest(x.statuses) k group by k) z),
    'depts', (select coalesce(jsonb_object_agg(dept, c), '{}') from (select dept, count(*) c from x group by dept) z),
    'notes', (select coalesce(jsonb_agg(problem_note order by problem_note), '[]') from x where problem_note is not null),
    'texts', (select coalesce(jsonb_agg(t order by i), '[]') from (select i, coalesce(jsonb_agg(x.texts[i] order by x.texts[i]) filter (where x.texts[i] <> ''), '[]') t
                 from x cross join generate_series(1, jsonb_array_length(f.form->'texts')) i group by i) z)) into r;
  return r;
end $$;
-- who has answered: yes / no only, no time
create function public.ev_who(p_form uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.ev_reader() then raise exception 'เฉพาะผู้ดูแลเมนูนี้และผู้บริหาร' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(nullif(p.name, ''), p.email), 'dept', s.dept,
            'done', exists (select 1 from public.ev_links l where l.form_id = p_form and l.user_id = p.id)) order by s.dept nulls last, p.name), '[]')
     from public.profiles p left join public.ss_people s on s.user_id = p.id
    where p.staff_status = 'active' and p.role in ('teacher', 'inspector', 'grade_head', 'counselor', 'admin', 'executive'));
end $$;

create function public.ev_form_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare f public.ev_forms; v_id uuid := nullif(p->>'id', '')::uuid; c jsonb := p->'form'; v_n int;
begin
  if auth.uid() is null or not private.acad_menu('ev') then raise exception 'เฉพาะผู้ดูแลเมนูประเมินการจัดสอบ' using errcode = '42501'; end if;
  if v_id is null then   -- a new round = a copy of an earlier one, closed
    select * into f from public.ev_forms where id = nullif(p->>'copy', '')::uuid;
    if not found then raise exception 'เลือกแบบประเมินที่จะคัดลอก' using errcode = '22023'; end if;
    insert into public.ev_forms (title, subtitle, intro, form, by_name) values (f.title, left('สำเนา ' || f.subtitle, 300), f.intro, f.form, private.acad_name(auth.uid())) returning id into v_id;
    perform private.acad_log('ev', 'สร้างแบบประเมินใหม่', 'คัดลอกจาก ' || f.subtitle, v_id::text);
    return jsonb_build_object('id', v_id);
  end if;
  select * into f from public.ev_forms where id = v_id for update;
  if not found then raise exception 'ไม่พบแบบประเมินนี้' using errcode = 'P0002'; end if;
  if c is not null and c <> f.form then
    select count(*) into v_n from public.ev_answers a where a.form_id = v_id;
    if v_n > 0 then raise exception 'มีผู้ตอบแล้ว แก้ข้อคำถามไม่ได้ (คัดลอกเป็นแบบใหม่ได้)' using errcode = '22023'; end if;
    if not private.ev_texts_ok(c->'statuses', 1, 20) or not private.ev_texts_ok(c->'depts', 1, 40) or not private.ev_texts_ok(c->'problems', 1, 40) or not private.ev_texts_ok(c->'texts', 0, 10)
       or jsonb_typeof(c->'none') is distinct from 'string' or not (c->'problems') @> jsonb_build_array(c->'none')
       or jsonb_typeof(c->'sides') is distinct from 'array' or jsonb_array_length(c->'sides') not between 1 and 10
       or exists (select 1 from jsonb_array_elements(c->'sides') s where length(btrim(coalesce(s->>'name', ''))) not between 1 and 200 or not private.ev_texts_ok(s->'items', 1, 30)) then
      raise exception 'ข้อคำถามไม่ถูกต้อง: ห้ามว่าง ห้ามซ้ำ ข้อละไม่เกิน 300 ตัวอักษร และต้องมี "ไม่พบปัญหา" ในตอนที่ 3' using errcode = '22023'; end if;
    update public.ev_forms set form = jsonb_build_object('statuses', c->'statuses', 'depts', c->'depts', 'problems', c->'problems', 'none', c->'none', 'texts', c->'texts',
      'sides', (select jsonb_agg(jsonb_build_object('name', s->>'name', 'items', s->'items')) from jsonb_array_elements(c->'sides') s)) where id = v_id;
    perform private.acad_log('ev', 'แก้ข้อคำถาม', f.subtitle, v_id::text);
  end if;
  update public.ev_forms set title = coalesce(btrim(p->>'title'), title), subtitle = coalesce(btrim(p->>'subtitle'), subtitle), intro = coalesce(btrim(p->>'intro'), intro),
    due = case when p ? 'due' then nullif(p->>'due', '')::date else due end, open = coalesce((p->>'open')::boolean, open), updated_at = now() where id = v_id;
  if (p->>'open')::boolean is distinct from f.open and p ? 'open' then perform private.acad_log('ev', case when (p->>'open')::boolean then 'เปิดรับแบบประเมิน' else 'ปิดรับแบบประเมิน' end, f.subtitle, v_id::text); end if;
  if p ? 'due' and nullif(p->>'due', '')::date is distinct from f.due then perform private.acad_log('ev', 'ตั้งวันสุดท้าย', f.subtitle || ' · ' || coalesce(nullif(p->>'due', ''), 'ไม่กำหนด'), v_id::text); end if;
  return jsonb_build_object('id', v_id);
end $$;
-- tell the staff who have not answered yet; once per 12 hours
create function public.ev_notify(p_form uuid) returns int language plpgsql security definer set search_path = '' as $$
declare f public.ev_forms; v_to uuid[];
begin
  if auth.uid() is null or not private.acad_menu('ev') then raise exception 'เฉพาะผู้ดูแลเมนูประเมินการจัดสอบ' using errcode = '42501'; end if;
  select * into f from public.ev_forms where id = p_form for update;
  if not found or not private.ev_is_open(f) then raise exception 'เปิดรับแบบประเมินก่อนจึงแจ้งเตือนได้' using errcode = '22023'; end if;
  if f.notified_at > now() - interval '12 hours' then raise exception 'แจ้งเตือนไปแล้วเมื่อ % น. เว้นอย่างน้อย 12 ชั่วโมง', to_char(f.notified_at at time zone 'Asia/Bangkok', 'HH24:MI') using errcode = '22023'; end if;
  v_to := array(select x.id from public.profiles x where x.staff_status = 'active' and x.role in ('teacher', 'inspector', 'grade_head', 'counselor', 'admin', 'executive')
                  and not exists (select 1 from public.ev_links l where l.form_id = p_form and l.user_id = x.id));
  update public.ev_forms set notified_at = now() where id = p_form;
  perform private.push_notify(v_to, 'แบบประเมินการจัดสอบรอคุณตอบ', left(f.subtitle, 200) || case when f.due is not null then ' · ภายใน ' || to_char(f.due, 'DD/MM/') || (extract(year from f.due)::int + 543) else '' end, '#/ev', 'ev-open');
  perform private.acad_log('ev', 'แจ้งเตือนครูที่ยังไม่ตอบ', f.subtitle || ' · ' || cardinality(v_to) || ' คน', p_form::text);
  return cardinality(v_to);
end $$;
do $do$ declare r record; begin
  for r in select p.oid::regprocedure x, n.nspname s from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.proname like 'ev\_%' and n.nspname in ('public', 'private') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.x);
    if r.s = 'public' then execute format('grant execute on function %s to authenticated', r.x); end if;
  end loop; end $do$;

insert into public.ev_forms (title, subtitle, intro, by_name, form) values (
'แบบประเมินผลการดำเนินงานและการพัฒนาการจัดสอบ', 'การสอบกลางภาคเรียนที่ 2 ปีการศึกษา 2569',
'แบบประเมินฉบับนี้จัดทำขึ้นเพื่อประเมินผลการดำเนินงานจัดสอบ ศึกษาปัญหาและอุปสรรค ตลอดจนรวบรวมข้อเสนอแนะจากผู้เกี่ยวข้อง เพื่อนำข้อมูลไปใช้ในการปรับปรุงและพัฒนาระบบการจัดสอบของโรงเรียนให้มีประสิทธิภาพยิ่งขึ้น โปรดเลือกระดับความคิดเห็นที่ตรงกับสภาพการดำเนินงานจริงมากที่สุด',
'กลุ่มบริหารวิชาการ (งานวัดผล)', $json${
"statuses":["ครูประจำวิชา","ครูผู้ดูแลห้องเรียน/ครูที่ปรึกษา","กรรมการคุมสอบ","กรรมการกลาง","หัวหน้ากลุ่มสาระการเรียนรู้","ผู้บริหาร/ผู้กำกับติดตาม","อื่น ๆ"],
"depts":["ภาษาไทย","คณิตศาสตร์","วิทยาศาสตร์","เทคโนโลยี (คอมพิวเตอร์)","สังคมศึกษา ศาสนา และวัฒนธรรม","สุขศึกษาและพลศึกษา","ศิลปะ","การงานอาชีพ","ภาษาอังกฤษ","ภาษาต่างประเทศที่สอง","งานแนะแนว","กลุ่มบริหาร/หน่วยงานอื่น ๆ"],
"sides":[
{"name":"การเตรียมความพร้อมและการจัดห้องสอบ","items":["การจัดห้องสอบเป็นไปตามผังและรูปแบบที่โรงเรียนกำหนด","ห้องสอบมีความสะอาด เป็นระเบียบเรียบร้อย และเก็บหนังสือเรียนหรือสิ่งของที่ไม่เกี่ยวข้องออกจากห้องสอบ","โต๊ะ เก้าอี้ และอุปกรณ์ภายในห้องสอบมีความพร้อมและจัดวางอย่างเหมาะสม","เครื่องปรับอากาศ ระบบไฟฟ้า และแสงสว่างภายในห้องสอบมีความพร้อมใช้งาน","มีการนิเทศ กำกับ และติดตามการเตรียมความพร้อมของห้องสอบก่อนวันสอบอย่างเป็นระบบ"]},
{"name":"การเตรียมข้อสอบและกระดาษคำตอบ","items":["ครูประจำวิชาจัดเตรียมข้อสอบตอนที่ 1 ตอนที่ 2 และทุกตอนที่กำหนดได้ครบถ้วน","กรรมการกลางตรวจสอบข้อสอบและกระดาษคำตอบก่อนจัดลงกระเป๋าข้อสอบได้ถูกต้องครบถ้วน","การจัดเตรียมกระเป๋าข้อสอบและอุปกรณ์การสอบเป็นไปตามตารางสอบ"]},
{"name":"การดำเนินงานระหว่างสอบ","items":["กรรมการคุมสอบตรวจสอบข้อสอบและกระดาษคำตอบทุกตอนให้ครบถ้วนก่อนเริ่มสอบ","กรรมการคุมสอบอยู่ปฏิบัติหน้าที่ภายในห้องสอบตลอดเวลาสอบ","กรรมการคุมสอบปฏิบัติตามระเบียบและคำชี้แจงการสอบอย่างเคร่งครัด","การปล่อยนักเรียนออกจากห้องสอบเป็นไปตามเวลาที่กำหนดและสัญญาณจากประชาสัมพันธ์","การประสานงานและการแก้ไขปัญหาระหว่างสอบเป็นไปอย่างรวดเร็วและเหมาะสม"]},
{"name":"การดำเนินงานหลังสอบ","items":["กรรมการกลางตรวจนับข้อสอบ กระดาษคำตอบทุกตอน และอุปกรณ์การสอบเมื่อรับคืนกระเป๋าข้อสอบได้ครบถ้วน","ครูประจำวิชาตรวจรับข้อสอบและกระดาษคำตอบทุกตอนคืนได้ครบถ้วน","เมื่อพบข้อสอบหรือกระดาษคำตอบไม่ครบ มีการแจ้งงานวัดผลและรายงานผู้เกี่ยวข้องเพื่อดำเนินการแก้ไขอย่างเหมาะสม"]},
{"name":"ภาพรวมและการพัฒนาระบบการจัดสอบ","items":["การประสานงานระหว่างผู้เกี่ยวข้องในแต่ละขั้นตอนมีความชัดเจนและเป็นระบบ","การแบ่งหน้าที่และความรับผิดชอบของผู้ปฏิบัติงานมีความเหมาะสม","ระบบการตรวจสอบความครบถ้วนของข้อสอบและกระดาษคำตอบทั้ง 5 จุดมีความเหมาะสม","ภาพรวมการดำเนินงานจัดสอบมีประสิทธิภาพและสามารถนำไปพัฒนาการจัดสอบในครั้งต่อไปได้"]}],
"problems":["การเตรียมและจัดห้องสอบโดยงานอาคารสถานที่","ความสะอาดและความพร้อมของห้องสอบโดยงานอาคารสถานที่","เครื่องปรับอากาศ ระบบไฟฟ้า และแสงสว่างโดยงานอาคารสถานที่","การจัดเตรียมข้อสอบของครูประจำวิชา","การจัดข้อสอบและกระดาษคำตอบลงกระเป๋าโดยกรรมการกลาง","การตรวจสอบข้อสอบและกระดาษคำตอบก่อนเริ่มสอบโดยกรรมการคุมสอบ","การปฏิบัติหน้าที่ของกรรมการคุมสอบ","การปล่อยนักเรียนออกจากห้องสอบโดยกรรมการคุมสอบ","การตรวจนับและรับคืนกระเป๋าข้อสอบโดยกรรมการกลาง","การตรวจรับข้อสอบและกระดาษคำตอบคืนของครูประจำวิชา","การประสานงานและการแก้ไขปัญหาของงานวัดผล/กรรมการกลาง","การประสานงานและการแก้ไขปัญหาของการดูแลนักเรียน/ฝ่ายกิจการนักเรียน","การประสานงานและการแก้ไขปัญหาของงานอาคารสถานที่","ไม่พบปัญหา","อื่น ๆ"],
"none":"ไม่พบปัญหา",
"texts":["ข้อเสนอแนะในการปรับปรุงการเตรียมความพร้อมและการจัดห้องสอบ","ข้อเสนอแนะในการพัฒนาระบบตรวจสอบข้อสอบและกระดาษคำตอบทั้ง 5 จุด","ข้อเสนอแนะในการกำกับดูแลและพัฒนาการปฏิบัติหน้าที่ของกรรมการคุมสอบและกรรมการกลาง","ข้อเสนอแนะอื่น ๆ เพื่อพัฒนาระบบการจัดสอบของโรงเรียน"]}$json$::jsonb);
