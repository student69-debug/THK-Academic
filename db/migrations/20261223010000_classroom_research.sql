-- วิจัยในชั้นเรียน (owner, 23 Dec 2026; design docs/superpowers/specs/2026-12-23-classroom-research-design.md)
-- rs_terms (term + open + due + rubric + forms + published) · rs_judges (judges per กลุ่มสาระ) · rs_works (1 per teacher per term)
-- rs_scores (1 per judge per work; total computed here) · bucket research (work PDFs <work id>/x.pdf, forms forms/x.pdf|docx)

create table public.rs_terms (
  term text primary key check (term ~ '^[12]/25[0-9]{2}$'),
  open boolean not null default true,
  due date,
  rubric jsonb not null default '[]'::jsonb check (jsonb_typeof(rubric) = 'array'),
  forms jsonb not null default '[]'::jsonb check (jsonb_typeof(forms) = 'array'),
  published_at timestamptz,
  by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.rs_judges (
  dept text not null check (length(dept) between 1 and 80),
  user_id uuid not null references auth.users (id) on delete cascade,
  by_name text,
  at timestamptz not null default now(),
  primary key (dept, user_id)
);
create table public.rs_works (
  id uuid primary key default gen_random_uuid(),
  term text not null references public.rs_terms (term) on update cascade,
  user_id uuid not null,                     -- no FK to profiles on purpose (never block a Student Life account delete)
  title text check (length(title) <= 300),
  name text check (length(name) <= 150),
  rank text check (rank in ('ครูผู้ช่วย', 'ครู (ยังไม่มีวิทยฐานะ)', 'ชำนาญการ', 'ชำนาญการพิเศษ', 'เชี่ยวชาญ', 'เชี่ยวชาญพิเศษ')),
  dept text check (length(dept) <= 80),
  file jsonb,
  status text not null default 'draft' check (status in ('draft', 'sent')),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, term)
);
create index rs_works_term_dept on public.rs_works (term, dept);
create table public.rs_scores (
  work_id uuid not null references public.rs_works (id) on delete cascade,
  judge_id uuid not null,
  judge_name text,
  items jsonb not null check (jsonb_typeof(items) = 'object'),
  total numeric(7,2) not null,
  note text check (length(note) <= 1000),
  at timestamptz not null default now(),
  primary key (work_id, judge_id)
);
create index rs_scores_judge on public.rs_scores (judge_id);

alter table public.rs_terms enable row level security;
alter table public.rs_judges enable row level security;
alter table public.rs_works enable row level security;
alter table public.rs_scores enable row level security;
revoke all on public.rs_terms, public.rs_judges, public.rs_works, public.rs_scores from anon, authenticated;
grant select on public.rs_terms, public.rs_judges, public.rs_works, public.rs_scores to authenticated;

-- a judge of the work's dept (rs_judges), THK-Academic admins, executives read works; teachers their own
create policy "staff read rs terms" on public.rs_terms for select to authenticated using ((select private.is_staff()));
create policy "staff read rs judges" on public.rs_judges for select to authenticated using ((select private.is_staff()));
create policy "read rs works" on public.rs_works for select to authenticated using (
  user_id = (select auth.uid()) or (select private.acad_admin()) or (select private.my_role()) = 'executive'
  or dept in (select j.dept from public.rs_judges j where j.user_id = (select auth.uid())));
create policy "read rs scores" on public.rs_scores for select to authenticated using (
  judge_id = (select auth.uid()) or (select private.acad_admin()) or (select private.my_role()) = 'executive');
create policy "staff only: rs terms" on public.rs_terms as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff only: rs judges" on public.rs_judges as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff only: rs works" on public.rs_works as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff only: rs scores" on public.rs_scores as restrictive for select to authenticated using ((select private.is_staff()));
create trigger zz_readonly_guard before insert or update or delete on public.rs_terms for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.rs_judges for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.rs_works for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.rs_scores for each statement execute function private.readonly_guard();

alter table public.acad_history drop constraint acad_history_menu_check;
alter table public.acad_history add constraint acad_history_menu_check
  check (menu = any (array['sv', 'lp', 'tt', 'sub', 'admins', 'ol', 'home', 'news', 'cal', 'mx', 'rs']));

insert into public.rs_terms (term, by_name) values ('2/2569', 'ระบบ (ตั้งต้นเมนูวิจัยในชั้นเรียน)');

-- judges of a dept (minus the owner), else THK-Academic admins
create function private.rs_route(p_dept text, p_owner uuid) returns uuid[] language plpgsql stable security definer set search_path = '' as $$
declare v uuid[];
begin
  v := array(select j.user_id from public.rs_judges j join public.profiles p on p.id = j.user_id
              where j.dept = p_dept and j.user_id <> p_owner and p.role not in ('pending', 'intern', 'parent', 'security') and p.staff_status = 'active');
  if coalesce(array_length(v, 1), 0) = 0 then
    v := array(select p.id from public.profiles p
                where coalesce((p.app_access->>'acad_admin')::boolean, false) and p.id <> p_owner
                  and p.role not in ('pending', 'intern', 'parent', 'security') and p.staff_status = 'active');
  end if;
  return v;
end $$;
revoke all on function private.rs_route(text, uuid) from public, anon, authenticated;

-- may this account score this work (judge of its dept, or an admin), never its own
create function private.rs_judge_ok(p_work uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select w.user_id <> auth.uid() and (private.acad_admin() or exists (select 1 from public.rs_judges j where j.dept = w.dept and j.user_id = auth.uid()))
                     from public.rs_works w where w.id = p_work), false) $$;
revoke all on function private.rs_judge_ok(uuid) from public, anon, authenticated;

-- storage: work PDFs (owner, no score yet) and forms (admins); 30 uploads a day
create function private.rs_upload_ok(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select (case when split_part(p_name, '/', 1) = 'forms'
            then coalesce(private.acad_admin(), false) and split_part(p_name, '/', 2) ~ '^[a-z0-9-]{1,40}\.(pdf|docx|doc)$'
          else coalesce((select w.user_id = auth.uid() and not exists (select 1 from public.rs_scores s where s.work_id = w.id)
                           from public.rs_works w where w.id = private.as_uuid(split_part(p_name, '/', 1))), false)
               and split_part(p_name, '/', 2) ~ '^[a-z0-9-]{1,40}\.pdf$' end)
     and (select count(*) from storage.objects o where o.bucket_id = 'research' and o.owner = auth.uid() and o.created_at > now() - interval '1 day') < 30 $$;
revoke all on function private.rs_upload_ok(text) from public, anon;
grant execute on function private.rs_upload_ok(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('research', 'research', false, 20971520,
        array['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
create policy "research upload" on storage.objects for insert to authenticated with check (bucket_id = 'research' and private.rs_upload_ok(name));
create policy "research delete" on storage.objects for delete to authenticated using (bucket_id = 'research' and owner = (select auth.uid()) and private.rs_upload_ok(name));
create policy "research read" on storage.objects for select to authenticated using (bucket_id = 'research' and (
  owner = (select auth.uid())
  or (split_part(name, '/', 1) = 'forms' and (select private.is_staff()) and exists (select 1 from public.rs_terms t where t.forms @> jsonb_build_array(jsonb_build_object('path', objects.name))))
  or exists (select 1 from public.rs_works w where w.id = private.as_uuid(split_part(objects.name, '/', 1)) and w.file->>'path' = objects.name)));

/* ---------- admin: term, rubric, forms, publish ---------- */
create function public.rs_term_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_term text := btrim(coalesce(p->>'term', '')); t public.rs_terms; f jsonb; v_ids text[] := '{}'; v_me text; v_scored boolean; v_new boolean := false;
begin
  if auth.uid() is null or not private.acad_admin() then raise exception 'เฉพาะผู้ดูแล TK-Academic' using errcode = '42501'; end if;
  if v_term !~ '^[12]/25[0-9]{2}$' then raise exception 'ภาคเรียนต้องเป็นแบบ 2/2569' using errcode = '22023'; end if;
  select coalesce(name, email) into v_me from public.profiles where id = auth.uid();
  if not exists (select 1 from public.rs_terms where term = v_term) then
    insert into public.rs_terms (term, rubric, by_name)
    values (v_term, coalesce((select x.rubric from public.rs_terms x order by x.created_at desc limit 1), '[]'::jsonb), v_me);
    v_new := true;
  end if;
  select * into t from public.rs_terms where term = v_term for update;
  v_scored := exists (select 1 from public.rs_scores s join public.rs_works w on w.id = s.work_id where w.term = v_term);
  if p ? 'rubric' and p->'rubric' is distinct from t.rubric then
    if v_scored then raise exception 'มีการให้คะแนนในภาคเรียนนี้แล้ว แก้ข้อประเมินไม่ได้' using errcode = '22023'; end if;
    if jsonb_typeof(p->'rubric') <> 'array' or jsonb_array_length(p->'rubric') not between 1 and 40 then raise exception 'ข้อประเมิน 1–40 ข้อ' using errcode = '22023'; end if;
    for f in select * from jsonb_array_elements(p->'rubric') loop
      if coalesce(f->>'id', '') !~ '^[a-z0-9]{1,12}$' or f->>'id' = any (v_ids) or length(btrim(coalesce(f->>'label', ''))) not between 1 and 300
         or coalesce(f->>'max', '') !~ '^[0-9]+(\.[0-9]{1,2})?$' or (f->>'max')::numeric not between 0.5 and 100 then
        raise exception 'ข้อประเมินไม่ถูกต้อง (ชื่อข้อ 1–300 ตัวอักษร คะแนนเต็ม 0.5–100)' using errcode = '22023'; end if;
      v_ids := v_ids || (f->>'id');
    end loop;
    update public.rs_terms set rubric = (select jsonb_agg(jsonb_build_object('id', e->>'id', 'label', btrim(e->>'label'), 'max', (e->>'max')::numeric)) from jsonb_array_elements(p->'rubric') e)
     where term = v_term;
    perform private.acad_log('rs', 'แก้ข้อประเมินงานวิจัย', 'ภาค ' || v_term || ' · ' || jsonb_array_length(p->'rubric') || ' ข้อ', v_term);
  end if;
  if p ? 'forms' then
    if jsonb_typeof(p->'forms') <> 'array' or jsonb_array_length(p->'forms') > 10 then raise exception 'แบบฟอร์มได้ไม่เกิน 10 ไฟล์' using errcode = '22023'; end if;
    for f in select * from jsonb_array_elements(p->'forms') loop
      if coalesce(f->>'path', '') !~ '^forms/[a-z0-9-]{1,40}\.(pdf|docx|doc)$' or length(coalesce(f->>'name', '')) not between 1 and 200
         or not exists (select 1 from storage.objects o where o.bucket_id = 'research' and o.name = f->>'path') then
        raise exception 'ไฟล์แบบฟอร์มไม่ถูกต้อง' using errcode = '22023'; end if;
    end loop;
    update public.rs_terms set forms = (select coalesce(jsonb_agg(jsonb_build_object('path', e->>'path', 'name', e->>'name', 'size', (e->>'size')::bigint)), '[]'::jsonb) from jsonb_array_elements(p->'forms') e)
     where term = v_term;
    perform private.acad_log('rs', 'แก้แบบฟอร์มให้ครูดาวน์โหลด', 'ภาค ' || v_term || ' · ' || jsonb_array_length(p->'forms') || ' ไฟล์', v_term);
  end if;
  if p ? 'open' and (p->>'open')::boolean is distinct from t.open then
    update public.rs_terms set open = (p->>'open')::boolean where term = v_term;
    perform private.acad_log('rs', case when (p->>'open')::boolean then 'เปิดรับงานวิจัย' else 'ปิดรับงานวิจัย' end, 'ภาค ' || v_term, v_term);
  end if;
  if p ? 'due' and nullif(p->>'due', '')::date is distinct from t.due then
    update public.rs_terms set due = nullif(p->>'due', '')::date where term = v_term;
    perform private.acad_log('rs', 'ตั้งกำหนดส่งงานวิจัย', 'ภาค ' || v_term || ' · ' || coalesce(p->>'due', 'ไม่มีกำหนด'), v_term);
  end if;
  if p ? 'published' and ((p->>'published')::boolean) is distinct from (t.published_at is not null) then
    update public.rs_terms set published_at = case when (p->>'published')::boolean then now() end where term = v_term;
    perform private.acad_log('rs', case when (p->>'published')::boolean then 'ประกาศผลงานวิจัย' else 'ถอนประกาศผลงานวิจัย' end, 'ภาค ' || v_term, v_term);
    if (p->>'published')::boolean then
      perform private.push_notify(array(select distinct w.user_id from public.rs_works w where w.term = v_term and w.status = 'sent'),
        'วิจัยในชั้นเรียน: ประกาศผลแล้ว', 'ภาคเรียน ' || v_term || ' · ดูคะแนนงานวิจัยของคุณ', '#/rs', 'rs-published');
    end if;
  end if;
  if v_new then perform private.acad_log('rs', 'เพิ่มภาคเรียนงานวิจัย', 'ภาค ' || v_term, v_term); end if;
  update public.rs_terms set updated_at = now() where term = v_term;
  select * into t from public.rs_terms where term = v_term;
  return to_jsonb(t);
end $$;

create function public.rs_judge_set(p_dept text, p_user uuid, p_on boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_name text; v_me text; v_dept text := btrim(coalesce(p_dept, ''));
begin
  if auth.uid() is null or not private.acad_admin() then raise exception 'เฉพาะผู้ดูแล TK-Academic' using errcode = '42501'; end if;
  if length(v_dept) not between 1 and 80 then raise exception 'กลุ่มสาระไม่ถูกต้อง' using errcode = '22023'; end if;
  select coalesce(name, email) into v_name from public.profiles where id = p_user and role not in ('pending', 'intern', 'parent', 'security');
  if v_name is null then raise exception 'ไม่พบบัญชีครูนี้' using errcode = '22023'; end if;
  select coalesce(name, email) into v_me from public.profiles where id = auth.uid();
  if p_on then insert into public.rs_judges (dept, user_id, by_name) values (v_dept, p_user, v_me) on conflict do nothing;
  else delete from public.rs_judges where dept = v_dept and user_id = p_user; end if;
  perform private.acad_log('rs', case when p_on then 'ตั้งกรรมการตรวจงานวิจัย' else 'เอากรรมการตรวจงานวิจัยออก' end, v_name || ' · ' || v_dept, null);
  return jsonb_build_object('ok', true);
end $$;

/* ---------- teacher: save / send own work ---------- */
create function public.rs_work_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_term text := btrim(coalesce(p->>'term', '')); t public.rs_terms; w public.rs_works; f jsonb; v_to uuid[]; v_first boolean;
begin
  if v_me is null or not coalesce(private.is_staff(), false) or private.my_role() = 'executive' then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  select * into t from public.rs_terms where term = v_term;
  if not found then raise exception 'ไม่พบภาคเรียนนี้' using errcode = '22023'; end if;
  if not t.open then raise exception 'ภาคเรียนนี้ปิดรับงานวิจัยแล้ว' using errcode = '22023'; end if;
  insert into public.rs_works (term, user_id, name, dept)
  values (v_term, v_me, (select coalesce(pr.name, pr.email) from public.profiles pr where pr.id = v_me), (select sp.dept from public.ss_people sp where sp.user_id = v_me))
  on conflict (user_id, term) do nothing;
  select * into w from public.rs_works where user_id = v_me and term = v_term for update;
  if exists (select 1 from public.rs_scores s where s.work_id = w.id) and (p ? 'title' or p ? 'name' or p ? 'rank' or p ? 'dept' or p ? 'file' or p ? 'send') then
    raise exception 'กรรมการเริ่มให้คะแนนแล้ว แก้งานไม่ได้' using errcode = '22023'; end if;
  if p ? 'title' then
    if length(btrim(coalesce(p->>'title', ''))) > 300 then raise exception 'ชื่อเรื่องยาวเกิน 300 ตัวอักษร' using errcode = '22023'; end if;
    update public.rs_works set title = nullif(btrim(p->>'title'), '') where id = w.id; end if;
  if p ? 'name' then
    if length(btrim(coalesce(p->>'name', ''))) > 150 then raise exception 'ชื่อยาวเกิน 150 ตัวอักษร' using errcode = '22023'; end if;
    update public.rs_works set name = nullif(btrim(p->>'name'), '') where id = w.id; end if;
  if p ? 'rank' then update public.rs_works set rank = nullif(p->>'rank', '') where id = w.id; end if;
  if p ? 'dept' then
    if length(btrim(coalesce(p->>'dept', ''))) > 80 then raise exception 'กลุ่มสาระไม่ถูกต้อง' using errcode = '22023'; end if;
    update public.rs_works set dept = nullif(btrim(p->>'dept'), '') where id = w.id; end if;
  if p ? 'file' then
    f := p->'file';
    if f is null or jsonb_typeof(f) = 'null' then update public.rs_works set file = null where id = w.id;
    else
      if coalesce(f->>'path', '') !~ ('^' || w.id || '/[a-z0-9-]{1,40}\.pdf$') or length(coalesce(f->>'name', '')) not between 1 and 200
         or not exists (select 1 from storage.objects o where o.bucket_id = 'research' and o.name = f->>'path' and o.owner = v_me) then
        raise exception 'ไฟล์งานวิจัยไม่ถูกต้อง' using errcode = '22023'; end if;
      update public.rs_works set file = jsonb_build_object('path', f->>'path', 'name', f->>'name', 'size', (f->>'size')::bigint) where id = w.id;
    end if;
  end if;
  update public.rs_works set updated_at = now() where id = w.id;
  select * into w from public.rs_works where id = w.id;
  if coalesce((p->>'send')::boolean, false) then
    if w.title is null or w.name is null or w.rank is null or w.dept is null or w.file is null then
      raise exception 'กรอกชื่อเรื่อง ชื่อ-นามสกุล วิทยฐานะ กลุ่มสาระ และแนบไฟล์ PDF ก่อนส่ง' using errcode = '22023'; end if;
    v_first := w.status = 'draft';
    update public.rs_works set status = 'sent', sent_at = coalesce(sent_at, now()) where id = w.id;
    perform private.acad_log('rs', case when v_first then 'ส่งงานวิจัย' else 'แก้งานวิจัยที่ส่งแล้ว' end, w.name || ' · ' || w.dept || ' · ' || w.title, w.id::text);
    if v_first then
      v_to := private.rs_route(w.dept, v_me);
      if coalesce(array_length(v_to, 1), 0) > 0 then
        perform private.push_notify(v_to, 'วิจัยในชั้นเรียน: มีงานวิจัยรอให้คะแนน', 'ภาค ' || w.term || ' · ' || w.dept, '#/rs?tab=check', 'rs-sent');
      end if;
    end if;
    select * into w from public.rs_works where id = w.id;
  end if;
  return to_jsonb(w);
end $$;

/* ---------- judge: score item by item (total computed here) ---------- */
create function public.rs_score_save(p_work uuid, p_items jsonb, p_note text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare w public.rs_works; t public.rs_terms; it jsonb; v numeric; v_total numeric := 0; v_out jsonb := '{}'::jsonb; v_me text;
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  select * into w from public.rs_works where id = p_work for update;
  if not found or not private.rs_judge_ok(p_work) then raise exception 'ไม่มีสิทธิ์ให้คะแนนงานนี้' using errcode = '42501'; end if;
  if w.status <> 'sent' then raise exception 'งานนี้ยังไม่ได้ส่ง' using errcode = '22023'; end if;
  select * into t from public.rs_terms where term = w.term;
  if t.published_at is not null then raise exception 'ประกาศผลแล้ว แก้คะแนนไม่ได้' using errcode = '22023'; end if;
  if jsonb_typeof(p_items) <> 'object' or jsonb_array_length(t.rubric) = 0 then raise exception 'ยังไม่มีข้อประเมิน' using errcode = '22023'; end if;
  for it in select * from jsonb_array_elements(t.rubric) loop
    if coalesce(p_items->>(it->>'id'), '') !~ '^[0-9]+(\.[0-9]{1,2})?$' then raise exception 'ให้คะแนนให้ครบทุกข้อ' using errcode = '22023'; end if;
    v := (p_items->>(it->>'id'))::numeric;
    if v > (it->>'max')::numeric then raise exception 'คะแนนข้อ "%" เกินคะแนนเต็ม %', left(it->>'label', 60), it->>'max' using errcode = '22023'; end if;
    v_total := v_total + v; v_out := v_out || jsonb_build_object(it->>'id', v);
  end loop;
  if length(coalesce(p_note, '')) > 1000 then raise exception 'ข้อเสนอแนะยาวเกิน 1000 ตัวอักษร' using errcode = '22023'; end if;
  select coalesce(name, email) into v_me from public.profiles where id = auth.uid();
  insert into public.rs_scores (work_id, judge_id, judge_name, items, total, note)
  values (p_work, auth.uid(), v_me, v_out, v_total, nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (work_id, judge_id) do update set items = excluded.items, total = excluded.total, note = excluded.note, judge_name = excluded.judge_name, at = now();
  perform private.acad_log('rs', 'ให้คะแนนงานวิจัย', coalesce(w.name, '') || ' · ' || v_total || ' คะแนน', w.id::text);
  return jsonb_build_object('ok', true, 'total', v_total);
end $$;

/* ---------- summary: every teacher of a dept + work + average ---------- */
create function public.rs_overview(p_term text) returns jsonb language sql stable security definer set search_path = '' as $$
  with me as (select auth.uid() u, coalesce(private.acad_admin(), false) or private.my_role() = 'executive' all_ok),
  depts as (select j.dept from public.rs_judges j, me where j.user_id = me.u),
  people as (
    select sp.user_id, coalesce(pr.name, pr.email) pname, sp.dept from public.ss_people sp join public.profiles pr on pr.id = sp.user_id
     where sp.dept is not null and pr.role not in ('pending', 'intern', 'parent', 'security') and pr.staff_status = 'active'
       and not exists (select 1 from public.rs_works w where w.user_id = sp.user_id and w.term = p_term)
    union all
    select w.user_id, coalesce(w.name, (select coalesce(pr.name, pr.email) from public.profiles pr where pr.id = w.user_id)), w.dept
      from public.rs_works w where w.term = p_term)
  select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', x.pname, 'dept', x.dept,
           'id', w.id, 'title', w.title, 'rank', w.rank, 'status', coalesce(w.status, 'none'), 'sent_at', w.sent_at, 'file', w.file,
           'judges', (select count(*) from public.rs_scores s where s.work_id = w.id),
           'avg', (select round(avg(s.total), 2) from public.rs_scores s where s.work_id = w.id),
           'mine', (select s.total from public.rs_scores s where s.work_id = w.id and s.judge_id = me.u),
           'scores', case when me.all_ok then (select jsonb_agg(jsonb_build_object('judge', s.judge_name, 'total', s.total, 'items', s.items) order by s.at)
                                                from public.rs_scores s where s.work_id = w.id) end)
           order by x.dept nulls last, x.pname), '[]'::jsonb)
    from people x cross join me
    left join public.rs_works w on w.user_id = x.user_id and w.term = p_term
   where coalesce(private.is_staff(), false) and (me.all_ok or x.dept in (select dept from depts)) $$;

/* ---------- teacher: own result after publish ---------- */
create function public.rs_my_result(p_term text) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when t.published_at is null or w.id is null then null else jsonb_build_object(
    'avg', (select round(avg(s.total), 2) from public.rs_scores s where s.work_id = w.id),
    'judges', (select count(*) from public.rs_scores s where s.work_id = w.id),
    'items', (select jsonb_object_agg(r->>'id', (select round(avg((s.items->>(r->>'id'))::numeric), 2) from public.rs_scores s where s.work_id = w.id))
                from jsonb_array_elements(t.rubric) r),
    'notes', (select jsonb_agg(s.note) from public.rs_scores s where s.work_id = w.id and s.note is not null)) end
    from public.rs_terms t left join public.rs_works w on w.term = t.term and w.user_id = auth.uid()
   where t.term = p_term and coalesce(private.is_staff(), false) $$;

revoke all on function public.rs_term_save(jsonb), public.rs_judge_set(text, uuid, boolean), public.rs_work_save(jsonb),
  public.rs_score_save(uuid, jsonb, text), public.rs_overview(text), public.rs_my_result(text) from public, anon;
grant execute on function public.rs_term_save(jsonb), public.rs_judge_set(text, uuid, boolean), public.rs_work_save(jsonb),
  public.rs_score_save(uuid, jsonb, text), public.rs_overview(text), public.rs_my_result(text) to authenticated;

/* ---------- notifications land in TK-Academic (#/rs), Drive copy of work PDFs ---------- */
do $$
declare s text; n text;
begin
  select prosrc into s from pg_proc where oid = 'private.push_notify(uuid[], text, text, text, text)'::regprocedure;
  n := replace(s, '(sv|tt|sub|lp|admins|academic|news|cal)', '(sv|tt|sub|lp|rs|admins|academic|news|cal)');
  if n = s then raise exception 'push_notify pattern not found'; end if;
  execute format('create or replace function private.push_notify(p_users uuid[], p_title text, p_body text, p_url text, p_tag text) returns integer language plpgsql security definer set search_path = %L as %s', '', quote_literal(n));

  select prosrc into s from pg_proc where oid = 'public.drive_sync_target(text, text)'::regprocedure;
  n := replace(s, $x$  elsif p_bucket = 'acad-news' then$x$, $x$  elsif p_bucket = 'research' then
    select w.term, w.dept, w.name, w.file->>'name' fname into c from public.rs_works w where w.id::text = split_part(p_path, '/', 1) and w.file->>'path' = p_path;
    if not found then return; end if;
    return query select 'วิจัยในชั้นเรียน', split_part(c.term, '/', 2), coalesce(c.dept, 'ยังไม่ระบุกลุ่มสาระ'),
      'ภาค' || split_part(c.term, '/', 1) || '_' || coalesce(c.name, 'ครู') || '_' || regexp_replace(regexp_replace(c.fname, '[\\/:*?"<>|]', '_', 'g'), '(?i)\.pdf$', '') || '.pdf', false;
  elsif p_bucket = 'acad-news' then$x$);
  if n = s then raise exception 'drive_sync_target pattern not found'; end if;
  execute format('create or replace function public.drive_sync_target(p_bucket text, p_path text) returns table(app text, year text, room text, file_name text, numbered boolean) language plpgsql stable security definer set search_path = %L as %s', '', quote_literal(n));

  select prosrc into s from pg_proc where oid = 'private.drive_retry_list(integer)'::regprocedure;
  n := replace(s, $x$'lesson-plans','gift-photos')$x$, $x$'lesson-plans','gift-photos','research')$x$);
  if n = s then raise exception 'drive_retry_list pattern not found'; end if;
  execute format('create or replace function private.drive_retry_list(p_limit integer) returns table(bucket text, path text, by_user uuid) language sql stable security definer set search_path = %L as %s', '', quote_literal(n));
end $$;
