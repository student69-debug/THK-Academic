-- นิเทศการจัดการเรียนรู้, round 1 (owner, 25 Dec 2026): documents, direct supervision on the school's 20-item form, photo, PDF, 2 of 3 levels per term.
-- The three tables have RLS on, NO policy and NO grant: everything goes through the ns_* functions, because scores are personal.
create table public.ns_rounds (
  term text primary key check (term ~ '^[12]/25[0-9]{2}$'),
  starts date, ends date, open boolean not null default false,
  by_name text, updated_at timestamptz not null default now(),
  check (starts is null or ends is null or ends >= starts)
);
create table public.ns_docs (
  id uuid primary key, term text not null references public.ns_rounds (term), user_id uuid not null, name text not null, dept text not null,
  kind text not null check (kind in ('plan', 'media')), code text not null check (length(code) <= 20), course text not null check (length(course) between 1 and 150),
  file jsonb, link text check (link ~ '^https://[^\s<>"]+$' and length(link) <= 500), at timestamptz not null default now(),
  check (num_nonnulls(file, link) = 1)
);
create index ns_docs_who on public.ns_docs (term, user_id);
create table public.ns_visits (
  id uuid primary key, term text not null references public.ns_rounds (term), user_id uuid not null, name text not null, dept text not null,
  level text not null check (level in ('exec', 'head', 'peer')), by_user uuid not null, by_name text not null, info jsonb not null default '{}',
  code text not null default '', course text not null default '', grade int check (grade between 1 and 6), room int check (room between 1 and 99), place text,
  day date, starts time, ends time, items jsonb not null default '{}', notes jsonb not null default '{}', found text, photo text, pdf text,
  sums jsonb, total int, status text not null default 'draft' check (status in ('draft', 'confirmed')), confirmed_at timestamptz,
  log jsonb not null default '[]', at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (user_id <> by_user)
);
create index ns_visits_who on public.ns_visits (term, user_id);
create index ns_visits_by on public.ns_visits (by_user, term);
create unique index ns_visits_one_draft on public.ns_visits (term, user_id, by_user) where status = 'draft';
do $$ declare t text; begin
  foreach t in array array['ns_rounds', 'ns_docs', 'ns_visits'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('create trigger zz_readonly_guard before insert or update or delete on public.%I for each statement execute function private.readonly_guard()', t);
  end loop;
end $$;
insert into public.ns_rounds (term) values ('2/2569');

/* ---------- rights ---------- */
create function private.ns_on(p_term text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ns_rounds r where r.term = p_term and r.open
    and (now() at time zone 'Asia/Bangkok')::date between coalesce(r.starts, '-infinity') and coalesce(r.ends, 'infinity')) $$;
create function private.ns_see_all() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.acad_menu('ns') or private.my_role() = 'executive', false) $$;
create function private.ns_my_depts() returns text[] language sql stable security definer set search_path = '' as $$
  select array(select h.dept from public.ss_heads h where h.user_id = auth.uid() and coalesce(private.is_staff(), false)) $$;
-- which level p_by has over p_user: exec = every group, head = own group, peer = a colleague of the same group; null = may not supervise
create function private.ns_level(p_by uuid, p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select case when p_by = p_user or t.id is null or t.role = 'executive' then null
    when b.role = 'executive' then 'exec'
    when exists (select 1 from public.ss_heads h where h.dept = d.dept and h.user_id = p_by) then 'head'
    when exists (select 1 from public.ss_people x where x.user_id = p_by and x.dept = d.dept) then 'peer' end
  from public.profiles b
  left join public.profiles t on t.id = p_user and t.staff_status = 'active' and t.role not in ('pending', 'intern', 'parent', 'security')
  join public.ss_people d on d.user_id = p_user and d.dept is not null
  where b.id = p_by and b.staff_status = 'active' and b.role not in ('pending', 'intern', 'parent', 'security') $$;
create function private.ns_sees(v public.ns_visits) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_staff(), false) and (v.by_user = auth.uid() or (v.status = 'confirmed' and (v.user_id = auth.uid() or private.ns_see_all() or v.dept = any (private.ns_my_depts())))) $$;

/* ---------- files: bucket supervision, doc/<doc id>/… and visit/<visit id>/photo-… | form-… ---------- */
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('supervision', 'supervision', false, 26214400,
  array['application/pdf', 'image/jpeg', 'image/png', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation']);
create function private.ns_upload_ok(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_staff(), false)
    and (select count(*) from storage.objects o where o.bucket_id = 'supervision' and o.owner = auth.uid() and o.created_at > now() - interval '1 day') < 100
    and case when p_name ~ '^doc/[0-9a-f-]{36}/[a-z0-9-]{1,40}\.(pdf|pptx?|docx?|jpg|png)$'
          then private.my_role() <> 'executive' and exists (select 1 from public.ns_rounds r where private.ns_on(r.term))
               and not exists (select 1 from public.ns_docs d where d.id = private.as_uuid(split_part(p_name, '/', 2)))
        when p_name ~ '^visit/[0-9a-f-]{36}/photo-[a-z0-9]{1,30}\.jpg$'
          then exists (select 1 from public.ns_visits v where v.id = private.as_uuid(split_part(p_name, '/', 2)) and v.by_user = auth.uid() and v.status = 'draft')
        when p_name ~ '^visit/[0-9a-f-]{36}/form-[a-z0-9]{1,30}\.pdf$'
          then exists (select 1 from public.ns_visits v where v.id = private.as_uuid(split_part(p_name, '/', 2)) and v.status = 'confirmed' and (v.by_user = auth.uid() or private.acad_menu('ns')))
        else false end $$;
create function private.ns_file_ok(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_staff(), false) and case split_part(p_name, '/', 1)
    when 'doc' then exists (select 1 from public.ns_docs d where d.id = private.as_uuid(split_part(p_name, '/', 2)) and d.file->>'path' = p_name
      and (d.user_id = auth.uid() or private.ns_see_all() or d.dept = any (private.ns_my_depts()) or private.ns_level(auth.uid(), d.user_id) is not null))
    when 'visit' then exists (select 1 from public.ns_visits v where v.id = private.as_uuid(split_part(p_name, '/', 2)) and p_name in (v.photo, v.pdf) and private.ns_sees(v))
    else false end $$;
-- a file that a saved row still points to stays (evidence)
create function private.ns_unused(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.ns_docs d where d.file->>'path' = p_name) and not exists (select 1 from public.ns_visits v where p_name in (v.photo, v.pdf)) $$;
create policy "supervision read" on storage.objects for select to authenticated using (bucket_id = 'supervision' and (owner = (select auth.uid()) or private.ns_file_ok(name)));
create policy "supervision upload" on storage.objects for insert to authenticated with check (bucket_id = 'supervision' and private.ns_upload_ok(name));
create policy "supervision delete" on storage.objects for delete to authenticated using (bucket_id = 'supervision' and owner = (select auth.uid()) and private.ns_unused(name));

/* ---------- reading ---------- */
create function private.ns_light(v public.ns_visits) returns jsonb language sql immutable set search_path = '' as $$
  select to_jsonb(v) - array['items', 'notes', 'found', 'photo', 'log', 'info', 'at'] || jsonb_build_object('photo', v.photo is not null) $$;
create function private.ns_doc_json(d public.ns_docs) returns jsonb language sql immutable set search_path = '' as $$ select to_jsonb(d) - array['name', 'dept', 'term'] $$;
create function private.ns_titles(p_user uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'position', coalesce((select a.position from public.acad_profiles a where a.user_id = p_user), (select l.info->>'position' from public.lp_plans l where l.user_id = p_user and l.info->>'position' <> '' order by l.term desc limit 1), ''),
    'rank', coalesce((select l.info->>'rank' from public.lp_plans l where l.user_id = p_user and l.info->>'rank' <> '' order by l.term desc limit 1), (select w.rank from public.rs_works w where w.user_id = p_user order by w.term desc limit 1), '')) $$;

create function public.ns_home(p_term text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); v_term text; v_exec boolean; v_dept text; v_heads text[];
begin
  if me is null or not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  select r.term into v_term from public.ns_rounds r order by (r.term = p_term) desc nulls last, r.open desc, split_part(r.term, '/', 2) desc, r.term desc limit 1;
  v_exec := private.my_role() = 'executive'; v_heads := private.ns_my_depts();
  select dept into v_dept from public.ss_people where user_id = me;
  return jsonb_build_object('term', v_term, 'on', private.ns_on(v_term),
    'rounds', (select coalesce(jsonb_agg(to_jsonb(r) order by split_part(r.term, '/', 2) desc, r.term desc), '[]') from public.ns_rounds r),
    'me', private.ns_titles(me) || jsonb_build_object('dept', v_dept, 'exec', v_exec, 'heads', v_heads, 'admin', private.acad_menu('ns')),
    'docs', (select coalesce(jsonb_agg(private.ns_doc_json(d) order by d.at), '[]') from public.ns_docs d where d.term = v_term and d.user_id = me),
    'got', (select coalesce(jsonb_agg(private.ns_light(v) order by v.day, v.starts), '[]') from public.ns_visits v where v.term = v_term and v.user_id = me and v.status = 'confirmed'),
    'made', (select coalesce(jsonb_agg(private.ns_light(v) order by v.updated_at desc), '[]') from public.ns_visits v where v.term = v_term and v.by_user = me),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'dept', s.dept,
          'level', case when v_exec then 'exec' when s.dept = any (v_heads) then 'head' else 'peer' end, 'plan', coalesce(x.plan, 0), 'media', coalesce(x.media, 0)) order by s.dept, p.name), '[]')
        from public.ss_people s join public.profiles p on p.id = s.user_id
        left join (select user_id, count(*) filter (where kind = 'plan') plan, count(*) filter (where kind = 'media') media from public.ns_docs where term = v_term group by 1) x on x.user_id = p.id
        where p.id <> me and p.staff_status = 'active' and p.role not in ('pending', 'intern', 'parent', 'security', 'executive') and s.dept is not null
          and (v_exec or s.dept = v_dept or s.dept = any (v_heads))));
end $$;

-- what the supervisor needs about one teacher: documents, titles, the teacher's lessons, subjects of the group
create function public.ns_teacher(p_term text, p_user uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_dept text;
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  select dept into v_dept from public.ss_people where user_id = p_user;
  if not (p_user = auth.uid() or private.ns_see_all() or coalesce(v_dept = any (private.ns_my_depts()), false) or private.ns_level(auth.uid(), p_user) is not null) then
    raise exception 'ดูได้เฉพาะครูที่คุณนิเทศได้' using errcode = '42501'; end if;
  return private.ns_titles(p_user) || jsonb_build_object('dept', v_dept,
    'docs', (select coalesce(jsonb_agg(private.ns_doc_json(d) order by d.kind desc, d.at), '[]') from public.ns_docs d where d.term = p_term and d.user_id = p_user),
    'slots', (select coalesce(jsonb_agg(jsonb_build_object('day', s.day, 'period', s.period, 'grade', s.grade, 'room', s.room, 'subject', s.subject, 'place', s.place, 'starts', to_char(e.starts, 'HH24:MI'), 'ends', to_char(e.ends, 'HH24:MI')) order by s.day, s.period, s.grade, s.room), '[]')
      from public.tt_teachers t join public.tt_slots s on s.year = t.year and s.term = t.term and s.teacher = t.name and s.kind = 'class'
      left join public.tt_periods e on e.year = s.year and e.term = s.term and e.period = s.period
      where t.confirmed and t.user_id = p_user and t.term = split_part(p_term, '/', 1)::int and t.year = split_part(p_term, '/', 2)::int),
    'courses', (select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name, 'own', c.own) order by c.own desc, c.code = '', c.code, c.name), '[]') from (
        select f.code, f.name, bool_or(r.user_id is not null) own from public.fu_courses f left join public.fu_reports r on r.course_id = f.id and r.user_id = p_user
        where f.dept = v_dept or r.user_id is not null group by 1, 2) c));
end $$;

create function private.ns_full(v public.ns_visits) returns jsonb language sql stable set search_path = '' as $$ select to_jsonb(v) - array['log'] || jsonb_build_object('mine', v.by_user = auth.uid()) $$;
create function public.ns_visit(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v public.ns_visits;
begin
  select * into v from public.ns_visits where id = p_id;
  if not found or not private.ns_sees(v) then raise exception 'ไม่พบผลการนิเทศนี้ หรือคุณไม่มีสิทธิ์ดู' using errcode = 'P0002'; end if;
  return private.ns_full(v);
end $$;

-- follow-up of every teacher: the head sees own group, executives and the menu's admins the whole school
create function public.ns_status(p_term text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean := private.ns_see_all(); v_heads text[] := private.ns_my_depts();
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) or not (v_all or cardinality(v_heads) > 0) then raise exception 'เฉพาะผู้บริหาร หัวหน้างานนิเทศ และหัวหน้ากลุ่มสาระ' using errcode = '42501'; end if;
  return jsonb_build_object(
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'dept', s.dept, 'plan', coalesce(x.plan, 0), 'media', coalesce(x.media, 0)) order by s.dept, p.name), '[]')
      from public.ss_people s join public.profiles p on p.id = s.user_id
      left join (select user_id, count(*) filter (where kind = 'plan') plan, count(*) filter (where kind = 'media') media from public.ns_docs where term = p_term group by 1) x on x.user_id = p.id
      where p.staff_status = 'active' and p.role not in ('pending', 'intern', 'parent', 'security', 'executive') and s.dept is not null and (v_all or s.dept = any (v_heads))),
    'visits', (select coalesce(jsonb_agg(private.ns_light(v) order by v.day desc, v.starts desc), '[]') from public.ns_visits v where v.term = p_term and v.status = 'confirmed' and (v_all or v.dept = any (v_heads))));
end $$;

/* ---------- writing ---------- */
create function public.ns_round_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_term text := btrim(coalesce(p->>'term', '')); v_s date := nullif(p->>'starts', '')::date; v_e date := nullif(p->>'ends', '')::date; v_open boolean := coalesce((p->>'open')::boolean, false);
begin
  if not coalesce(private.acad_menu('ns'), false) then raise exception 'เฉพาะหัวหน้างานนิเทศ (ผู้ดูแลเมนูนี้)' using errcode = '42501'; end if;
  if v_term !~ '^[12]/25[0-9]{2}$' then raise exception 'ภาคเรียนต้องเป็นแบบ 1/2570' using errcode = '22023'; end if;
  if v_e < v_s then raise exception 'วันสิ้นสุดต้องไม่ก่อนวันเริ่ม' using errcode = '22023'; end if;
  insert into public.ns_rounds (term, starts, ends, open, by_name) values (v_term, v_s, v_e, v_open, private.acad_name(auth.uid()))
  on conflict (term) do update set starts = excluded.starts, ends = excluded.ends, open = excluded.open, by_name = excluded.by_name, updated_at = now();
  perform private.acad_log('ns', 'ตั้งรอบการนิเทศ', v_term || case when v_open then ' · เปิด' else ' · ปิด' end || coalesce(' · ' || to_char(v_s, 'DD/MM/YYYY'), '') || coalesce(' – ' || to_char(v_e, 'DD/MM/YYYY'), ''), v_term);
  return jsonb_build_object('ok', true);
end $$;

create function public.ns_doc_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); v_id uuid := private.as_uuid(p->>'id'); v_term text := p->>'term'; v_dept text; f jsonb := p->'file'; v_link text := nullif(btrim(coalesce(p->>'link', '')), ''); d public.ns_docs;
begin
  if me is null or not coalesce(private.is_staff(), false) or private.my_role() = 'executive' then raise exception 'เฉพาะครูผู้สอน' using errcode = '42501'; end if;
  if not private.ns_on(v_term) then raise exception 'รอบการนิเทศนี้ยังไม่เปิด หรือปิดแล้ว' using errcode = '22023'; end if;
  select dept into v_dept from public.ss_people where user_id = me;
  if v_dept is null then raise exception 'ยังไม่ได้ระบุกลุ่มสาระของคุณ แจ้งผู้ดูแลก่อน' using errcode = '22023'; end if;
  if v_id is null or coalesce(p->>'kind', '') not in ('plan', 'media') or btrim(coalesce(p->>'course', '')) = '' then raise exception 'เลือกรายวิชาและประเภทเอกสาร' using errcode = '22023'; end if;
  if v_link is null then
    if coalesce(f->>'path', '') !~ ('^doc/' || v_id || '/') or btrim(coalesce(f->>'name', '')) = '' or not private.acad_file_owned('supervision', f->>'path', me) then raise exception 'ไม่พบไฟล์ที่อัปโหลด' using errcode = '22023'; end if;
    f := jsonb_build_object('path', f->>'path', 'name', left(btrim(f->>'name'), 150), 'size', coalesce((f->>'size')::bigint, 0));
  else f := null; if v_link !~ '^https://[^\s<>"]+$' or length(v_link) > 500 then raise exception 'ลิงก์ต้องขึ้นต้นด้วย https://' using errcode = '22023'; end if; end if;
  if (select count(*) from public.ns_docs where term = v_term and user_id = me) >= 30 then raise exception 'แนบได้ไม่เกิน 30 รายการต่อภาคเรียน' using errcode = '22023'; end if;
  insert into public.ns_docs (id, term, user_id, name, dept, kind, code, course, file, link)
  values (v_id, v_term, me, private.acad_name(me), v_dept, p->>'kind', left(btrim(coalesce(p->>'code', '')), 20), left(btrim(p->>'course'), 150), f, v_link) returning * into d;
  perform private.acad_log('ns', case d.kind when 'plan' then 'ส่งแผน (นิเทศ)' else 'ส่งสื่อ (นิเทศ)' end, v_term || ' · ' || d.code || ' ' || d.course || ' · ' || coalesce(d.file->>'name', d.link), d.id::text);
  return private.ns_doc_json(d);
end $$;
create function public.ns_doc_delete(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.ns_docs;
begin
  select * into d from public.ns_docs where id = p_id and user_id = auth.uid() and coalesce(private.is_staff(), false) for update;
  if not found then raise exception 'ไม่พบเอกสารนี้' using errcode = 'P0002'; end if;
  if not private.ns_on(d.term) then raise exception 'รอบการนิเทศนี้ปิดแล้ว ลบไม่ได้' using errcode = '22023'; end if;
  delete from public.ns_docs where id = p_id;
  perform private.acad_log('ns', 'ลบเอกสาร (นิเทศ)', d.term || ' · ' || d.code || ' ' || d.course || ' · ' || coalesce(d.file->>'name', d.link), d.id::text);
  return jsonb_build_object('ok', true, 'path', d.file->>'path');
end $$;

-- one visit: draft as often as needed, confirm = the database counts the scores and closes the form
create function public.ns_visit_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); v public.ns_visits; v_id uuid := private.as_uuid(p->>'id'); v_new boolean; v_user uuid; v_term text; v_level text; v_ok boolean := coalesce((p->>'confirm')::boolean, false);
  v_items jsonb := '{}'; v_notes jsonb := '{}'; i int; x text; v_today date := (now() at time zone 'Asia/Bangkok')::date; v_sums jsonb; v_total int;
begin
  if me is null or not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  if v_id is null then raise exception 'ไม่มีรหัสรายการ' using errcode = '22023'; end if;
  select * into v from public.ns_visits where id = v_id for update; v_new := not found;
  if not v_new then
    if v.by_user <> me then raise exception 'แก้ได้เฉพาะผู้นิเทศที่สร้างรายการนี้' using errcode = '42501'; end if;
    if v.status <> 'draft' then raise exception 'ยืนยันผลแล้ว แก้ไม่ได้ · ให้หัวหน้างานนิเทศเปิดให้แก้ก่อน' using errcode = '22023'; end if;
    if (p->>'seen')::timestamptz is distinct from v.updated_at then raise exception 'รายการนี้ถูกแก้จากอีกหน้าต่างหรืออีกเครื่อง โหลดหน้าใหม่ก่อน' using errcode = 'PT409'; end if;
    v_user := v.user_id; v_term := v.term;
  else v_user := private.as_uuid(p->>'user'); v_term := p->>'term'; end if;
  if not private.ns_on(v_term) then raise exception 'รอบการนิเทศนี้ยังไม่เปิด หรือปิดแล้ว' using errcode = '22023'; end if;
  if v_user = me then raise exception 'นิเทศตนเองไม่ได้' using errcode = '42501'; end if;
  v_level := private.ns_level(me, v_user);
  if v_level is null then raise exception 'นิเทศได้เฉพาะครูในกลุ่มสาระของคุณ (ผู้บริหารนิเทศได้ทุกกลุ่ม)' using errcode = '42501'; end if;
  for i in 1..20 loop
    x := nullif(p->'items'->>('q' || i), '');
    if x is not null then if x !~ '^[1-5]$' then raise exception 'ข้อ %: คะแนน 1–5', i using errcode = '22023'; end if; v_items := v_items || jsonb_build_object('q' || i, x::int); end if;
    x := nullif(btrim(coalesce(p->'notes'->>('q' || i), '')), '');
    if x is not null then v_notes := v_notes || jsonb_build_object('q' || i, left(x, 200)); end if;
  end loop;
  if v_new then
    begin
      insert into public.ns_visits (id, term, user_id, name, dept, level, by_user, by_name)
      select v_id, v_term, v_user, private.acad_name(v_user), s.dept, v_level, me, private.acad_name(me) from public.ss_people s where s.user_id = v_user;
    exception when unique_violation then raise exception 'คุณมีร่างการนิเทศของครูคนนี้อยู่แล้ว เปิดร่างเดิมได้ที่แท็บ นิเทศครู' using errcode = '22023'; end;
  end if;
  update public.ns_visits set level = v_level, code = left(btrim(coalesce(p->>'code', '')), 20), course = left(btrim(coalesce(p->>'course', '')), 150),
    grade = nullif(p->>'grade', '')::int, room = nullif(p->>'room', '')::int, place = nullif(left(btrim(coalesce(p->>'place', '')), 100), ''),
    day = nullif(p->>'day', '')::date, starts = nullif(p->>'starts', '')::time, ends = nullif(p->>'ends', '')::time, items = v_items, notes = v_notes,
    found = nullif(left(btrim(coalesce(p->>'found', '')), 2000), ''),
    info = (select jsonb_object_agg(k, left(btrim(coalesce(p->'info'->>k, '')), 80)) from unnest(array['position', 'rank', 'by_position', 'by_rank']) k),
    photo = nullif(p->>'photo', ''), updated_at = clock_timestamp() where id = v_id returning * into v;
  if v.photo is not null and (v.photo !~ ('^visit/' || v_id || '/photo-') or not private.acad_file_owned('supervision', v.photo, me)) then raise exception 'ไม่พบรูปที่อัปโหลด' using errcode = '22023'; end if;
  if v.day > v_today then raise exception 'วันที่นิเทศต้องไม่เกินวันนี้' using errcode = '22023'; end if;
  if v_ok then
    if v.course = '' or v.grade is null or v.room is null then raise exception 'ใส่รายวิชา ชั้น และห้อง' using errcode = '22023'; end if;
    if v.day is null or v.starts is null or v.ends is null or v.ends <= v.starts then raise exception 'ใส่วันที่และเวลาที่นิเทศให้ครบ (เวลาสิ้นสุดต้องหลังเวลาเริ่ม)' using errcode = '22023'; end if;
    if (select count(*) from jsonb_object_keys(v_items)) <> 20 then raise exception 'ให้คะแนนให้ครบ 20 ข้อ' using errcode = '22023'; end if;
    select jsonb_build_object('s1', sum(e.value::int) filter (where n <= 6), 's2', sum(e.value::int) filter (where n between 7 and 11), 's3', sum(e.value::int) filter (where n between 12 and 15), 's4', sum(e.value::int) filter (where n >= 16)), sum(e.value::int)
      into v_sums, v_total from jsonb_each_text(v_items) e cross join lateral (select substr(e.key, 2)::int n) k;
    update public.ns_visits set status = 'confirmed', confirmed_at = now(), sums = v_sums, total = v_total, pdf = null,
      log = log || jsonb_build_object('at', now(), 'a', 'confirm', 'total', v_total), updated_at = clock_timestamp() where id = v_id returning * into v;
    perform private.acad_log('ns', 'ยืนยันผลการนิเทศ', v.term || ' · ' || v.name || ' · ' || v.code || ' ' || v.course, v.id::text);
    perform private.push_notify(array[v.user_id], 'นิเทศการจัดการเรียนรู้: มีผลการนิเทศใหม่', v.term || ' · ' || case v.level when 'exec' then 'ผู้บริหาร' when 'head' then 'หัวหน้ากลุ่มสาระ' else 'เพื่อนครู' end || ' · แตะเพื่อดูผลและ PDF', '#/ns?tab=mine', 'ns-result');
  end if;
  return private.ns_full(v);
end $$;
create function public.ns_visit_delete(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.ns_visits;
begin
  select * into v from public.ns_visits where id = p_id and by_user = auth.uid() and coalesce(private.is_staff(), false) for update;
  if not found then raise exception 'ไม่พบรายการนี้' using errcode = 'P0002'; end if;
  if v.status <> 'draft' then raise exception 'ยืนยันผลแล้ว ลบไม่ได้' using errcode = '22023'; end if;
  delete from public.ns_visits where id = p_id;
  perform private.acad_log('ns', 'ลบร่างการนิเทศ', v.term || ' · ' || v.name, v.id::text);
  return jsonb_build_object('ok', true, 'path', v.photo);
end $$;
create function public.ns_visit_pdf(p_id uuid, p_path text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.ns_visits;
begin
  select * into v from public.ns_visits where id = p_id for update;
  if not found or not coalesce(private.is_staff(), false) or not (v.by_user = auth.uid() or private.acad_menu('ns')) then raise exception 'ไม่พบรายการนี้' using errcode = 'P0002'; end if;
  if v.status <> 'confirmed' then raise exception 'ยืนยันผลก่อนจึงสร้าง PDF ได้' using errcode = '22023'; end if;
  if p_path !~ ('^visit/' || p_id || '/form-') or not private.acad_file_owned('supervision', p_path, auth.uid()) then raise exception 'ไม่พบไฟล์ PDF ที่อัปโหลด' using errcode = '22023'; end if;
  update public.ns_visits set pdf = p_path where id = p_id;   -- updated_at stays: the result did not change
  return jsonb_build_object('ok', true);
end $$;
create function public.ns_visit_reopen(p_id uuid, p_note text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.ns_visits; v_note text := btrim(coalesce(p_note, ''));
begin
  if not coalesce(private.acad_menu('ns'), false) then raise exception 'เฉพาะหัวหน้างานนิเทศ (ผู้ดูแลเมนูนี้)' using errcode = '42501'; end if;
  if length(v_note) not between 3 and 300 then raise exception 'ใส่เหตุผล 3–300 ตัวอักษร' using errcode = '22023'; end if;
  select * into v from public.ns_visits where id = p_id and status = 'confirmed' for update;
  if not found then raise exception 'ไม่พบผลที่ยืนยันแล้ว' using errcode = 'P0002'; end if;
  begin
    update public.ns_visits set status = 'draft', confirmed_at = null, sums = null, total = null, pdf = null,
      log = log || jsonb_build_object('at', now(), 'a', 'reopen', 'by', private.acad_name(auth.uid()), 'note', v_note, 'total', v.total), updated_at = clock_timestamp() where id = p_id;
  exception when unique_violation then raise exception 'ผู้นิเทศมีร่างอื่นของครูคนนี้ค้างอยู่ ให้ลบหรือยืนยันร่างนั้นก่อน' using errcode = '22023'; end;
  perform private.acad_log('ns', 'เปิดให้แก้ผลการนิเทศ', v.term || ' · ' || v.name || ' · ผู้นิเทศ ' || v.by_name || ' · ' || v_note, v.id::text);
  perform private.push_notify(array[v.by_user], 'นิเทศการจัดการเรียนรู้: เปิดให้แก้ผลการนิเทศ', left(v_note, 200), '#/ns?tab=visit', 'ns-reopen');
  return jsonb_build_object('ok', true);
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure sig, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.proname like 'ns\_%' and n.nspname in ('public', 'private') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'public' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
grant execute on function private.ns_file_ok(text), private.ns_upload_ok(text), private.ns_unused(text) to authenticated;   -- used by the storage policies

/* ---------- shared objects of TK-Academic ---------- */
alter table public.acad_history drop constraint acad_history_menu_check, add constraint acad_history_menu_check check (menu in ('sv', 'lp', 'tt', 'sub', 'admins', 'ol', 'home', 'news', 'cal', 'mx', 'rs', 'ev', 'fu', 'ns'));
alter table public.acad_menu_admins drop constraint acad_menu_admins_menu_check, add constraint acad_menu_admins_menu_check check (menu in ('sv', 'lp', 'rs', 'tt', 'sub', 'ol', 'mx', 'news', 'ev', 'fu', 'ns'));
do $m$ declare s text; r record; begin
  for r in select * from (values
    ('public.acad_menu_admin_set(text,uuid,boolean)', 'when ''lp'' then ''แผนการสอน''', 'when ''ns'' then ''นิเทศการจัดการเรียนรู้'' when ''lp'' then ''แผนการสอน'''),
    ('private.push_notify(uuid[],text,text,text,text)', '|news|cal)', '|news|cal|ns)'),
    ('private.readonly_guard()', '''ev_answers'', ''ev_links'')', '''ev_answers'', ''ev_links'', ''ns_visits'')'),
    ('private.drive_retry_list(integer)', '''life-news'',''research'')', '''life-news'',''research'',''supervision'')'),
    ('public.drive_sync_target(text,text)', '  elsif p_bucket = ''acad-news'' then', $x$  elsif p_bucket = 'supervision' then
    if split_part(p_path, '/', 1) = 'doc' then
      select d.term, d.dept, d.name, case d.kind when 'plan' then 'แผน' else 'สื่อ' end || '_' || case when d.code = '' then '' else d.code || '_' end || left(regexp_replace(d.file->>'name', '\.[A-Za-z]+$', ''), 80) || '_' || left(d.id::text, 4) || substring(p_path from '\.[a-z]+$') fname
        into c from public.ns_docs d where d.id = private.as_uuid(split_part(p_path, '/', 2)) and d.file->>'path' = p_path;
    else
      select v.term, v.dept, v.name, case v.level when 'exec' then 'นิเทศ_ผู้บริหาร_' when 'head' then 'นิเทศ_หัวหน้ากลุ่มสาระ_' else 'นิเทศ_เพื่อนครู_' end || to_char(v.day, 'YYYY-MM-DD') || '_' || left(v.id::text, 8) || case when p_path = v.pdf then '.pdf' else '_ภาพ.jpg' end fname
        into c from public.ns_visits v where v.id = private.as_uuid(split_part(p_path, '/', 2)) and v.status = 'confirmed' and p_path in (v.photo, v.pdf);
    end if;
    if not found then return; end if;
    return query select 'นิเทศการจัดการเรียนรู้', split_part(c.term, '/', 2) || ' ภาคเรียนที่ ' || split_part(c.term, '/', 1),
      regexp_replace(c.dept || ' - ' || c.name, '[\\/:*?"<>|]', '_', 'g'), regexp_replace(c.fname, '[\\/:*?"<>|]', '_', 'g'), false;
  elsif p_bucket = 'acad-news' then$x$)) t (f, a, b) loop
    s := pg_get_functiondef(r.f::regprocedure);
    if (length(s) - length(replace(s, r.a, ''))) / length(r.a) <> 1 then raise exception 'patch %', r.f; end if;
    execute replace(s, r.a, r.b);
  end loop;
end $m$;
