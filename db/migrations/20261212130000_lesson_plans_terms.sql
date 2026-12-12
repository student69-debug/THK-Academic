-- แผนการสอน: per ภาคเรียน + บันทึกหลังแผน (spec §10). lp_plans had 0 rows when written, so columns are replaced directly.
-- lp_settings: term (e.g. 2/2569), plan_due, post_due, remind · lp_plans: kind plan|post, term · unique (user_id, term, kind)

alter table public.lp_settings add column term text, add column plan_due date, add column post_due date;
update public.lp_settings set term = coalesce((select s.term from public.sv_settings s where s.id = 1), '2/2569'), plan_due = due where id = 1;
alter table public.lp_settings alter column term set not null, add constraint lp_settings_term_check check (term ~ '^[12]/25[0-9]{2}$');
alter table public.lp_settings drop column year, drop column due;

alter table public.lp_plans drop constraint lp_plans_user_id_year_key;
drop index if exists public.lp_plans_year_status;
alter table public.lp_plans drop column year,
  add column term text not null check (term ~ '^[12]/25[0-9]{2}$'),
  add column kind text not null default 'plan' check (kind in ('plan', 'post'));
alter table public.lp_plans add constraint lp_plans_user_term_kind unique (user_id, term, kind);
create index lp_plans_term_status on public.lp_plans (term, status);

drop table private.lp_reminded;
create table private.lp_reminded (day date not null, kind text not null, people int not null default 0, at timestamptz not null default now(), primary key (day, kind));
alter table private.lp_reminded enable row level security;
revoke all on private.lp_reminded from public, anon, authenticated;

create or replace function private.lp_kind_th(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case when p_kind = 'post' then 'บันทึกหลังแผน' else 'แผนการสอน' end $$;
revoke all on function private.lp_kind_th(text) from public, anon, authenticated;

create or replace function public.lp_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_term text; v_kind text := coalesce(p->>'kind', 'plan'); r public.lp_plans; f jsonb; v_note text;
begin
  if v_me is null or not coalesce(private.is_staff(), false) or private.my_role() = 'executive' then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  if v_kind not in ('plan', 'post') then raise exception 'ชนิดเอกสารไม่ถูกต้อง' using errcode = '22023'; end if;
  select s.term into v_term from public.lp_settings s where s.id = 1;
  if v_kind = 'post' and not exists (select 1 from public.lp_plans x where x.user_id = v_me and x.term = v_term and x.kind = 'plan' and x.status = 'passed') then
    raise exception 'ส่งบันทึกหลังแผนได้เมื่อแผนการสอนของภาคเรียนนี้ผ่านแล้ว' using errcode = '22023';
  end if;
  insert into public.lp_plans (user_id, name, dept, term, kind)
  values (v_me, (select coalesce(pr.name, pr.email) from public.profiles pr where pr.id = v_me), (select sp.dept from public.ss_people sp where sp.user_id = v_me), v_term, v_kind)
  on conflict (user_id, term, kind) do nothing;
  select * into r from public.lp_plans where user_id = v_me and term = v_term and kind = v_kind for update;
  if p ? 'files' or p ? 'note' then
    if r.status not in ('draft', 'returned') then raise exception 'ส่งแล้ว แก้ไม่ได้ระหว่างรอตรวจ / หลังผ่าน' using errcode = '42501'; end if;
    if p ? 'files' then
      if jsonb_typeof(p->'files') <> 'array' or jsonb_array_length(p->'files') > 10 then raise exception 'แนบได้ไม่เกิน 10 ไฟล์' using errcode = '22023'; end if;
      for f in select * from jsonb_array_elements(p->'files') loop
        if coalesce(f->>'path', '') !~ ('^' || r.id || '/[a-z0-9-]{1,40}\.pdf$') or length(coalesce(f->>'name', '')) not between 1 and 200
           or not exists (select 1 from storage.objects o where o.bucket_id = 'lesson-plans' and o.name = f->>'path' and o.owner = v_me) then
          raise exception 'ไฟล์แนบไม่ถูกต้อง' using errcode = '22023';
        end if;
      end loop;
      update public.lp_plans set files = (select coalesce(jsonb_agg(jsonb_build_object('path', e->>'path', 'name', e->>'name', 'size', (e->>'size')::bigint)), '[]'::jsonb) from jsonb_array_elements(p->'files') e),
        updated_at = now() where id = r.id;
    end if;
    if p ? 'note' then
      v_note := nullif(btrim(coalesce(p->>'note', '')), '');
      if length(v_note) > 500 then raise exception 'หมายเหตุยาวเกิน 500 ตัวอักษร' using errcode = '22023'; end if;
      update public.lp_plans set note = v_note, updated_at = now() where id = r.id;
    end if;
    select * into r from public.lp_plans where id = r.id;
  end if;
  return to_jsonb(r);
end $$;

create or replace function public.lp_send(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.lp_plans; v_dept text; v_to uuid[];
begin
  select * into r from public.lp_plans where id = p_id for update;
  if not found or r.user_id <> auth.uid() then raise exception 'ไม่พบเอกสารนี้' using errcode = '42501'; end if;
  if r.status not in ('draft', 'returned') then raise exception 'ส่งไปแล้ว' using errcode = '22023'; end if;
  if jsonb_array_length(r.files) = 0 then raise exception 'แนบไฟล์ PDF ก่อนส่ง' using errcode = '22023'; end if;
  if r.kind = 'post' and not exists (select 1 from public.lp_plans x where x.user_id = r.user_id and x.term = r.term and x.kind = 'plan' and x.status = 'passed') then
    raise exception 'ส่งบันทึกหลังแผนได้เมื่อแผนการสอนของภาคเรียนนี้ผ่านแล้ว' using errcode = '22023';
  end if;
  select sp.dept into v_dept from public.ss_people sp where sp.user_id = r.user_id;
  update public.lp_plans set status = 'sent', sent_at = now(), dept = v_dept,
    name = (select coalesce(pr.name, pr.email) from public.profiles pr where pr.id = r.user_id),
    log = private.lp_log(log, 'send', null), updated_at = now() where id = p_id;
  v_to := private.lp_route(v_dept, r.user_id);
  if coalesce(array_length(v_to, 1), 0) > 0 then
    perform private.push_notify(v_to, private.lp_kind_th(r.kind) || ': มีเอกสารรอคุณตรวจ', 'ภาค ' || r.term || ' · ' || coalesce(v_dept, 'ยังไม่ระบุกลุ่มสาระ'), '#/lp?tab=check', 'lp-sent');
  end if;
  return jsonb_build_object('ok', true, 'checkers', coalesce(array_length(v_to, 1), 0));
end $$;

create or replace function public.lp_check(p_id uuid, p_ok boolean, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.lp_plans; v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_name text;
begin
  select * into r from public.lp_plans where id = p_id for update;
  if not found then raise exception 'ไม่พบเอกสารนี้' using errcode = '42501'; end if;
  if r.user_id = auth.uid() or not (auth.uid() = any(private.lp_route(r.dept, r.user_id)) or private.acad_admin()) then
    raise exception 'คุณไม่ได้เป็นผู้ตรวจเอกสารนี้' using errcode = '42501'; end if;
  if r.status <> 'sent' then raise exception 'เอกสารนี้ตรวจไปแล้ว' using errcode = '40001'; end if;
  if not p_ok and length(coalesce(v_note, '')) < 3 then raise exception 'ใส่เหตุผลที่ส่งกลับ' using errcode = '22023'; end if;
  if length(v_note) > 1000 then raise exception 'ข้อเสนอแนะยาวเกิน 1000 ตัวอักษร' using errcode = '22023'; end if;
  select coalesce(pr.name, pr.email) into v_name from public.profiles pr where pr.id = auth.uid();
  update public.lp_plans set status = case when p_ok then 'passed' else 'returned' end, checked_by = auth.uid(), checked_name = v_name,
    checked_at = now(), check_note = v_note, log = private.lp_log(log, case when p_ok then 'pass' else 'return' end, v_note), updated_at = now()
   where id = p_id;
  perform private.push_notify(array[r.user_id], private.lp_kind_th(r.kind) || ': ' || case when p_ok then 'ผ่านแล้ว' else 'ส่งกลับให้แก้' end,
    'ภาค ' || r.term || ' · ' || case when p_ok then 'ผู้ตรวจ ' || coalesce(v_name, '') else 'ดูข้อเสนอแนะแล้วส่งใหม่' end, '#/lp', 'lp-checked');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.lp_reopen(p_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.lp_plans; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not private.acad_admin() then raise exception 'เฉพาะผู้ดูแล THK-Academic' using errcode = '42501'; end if;
  select * into r from public.lp_plans where id = p_id for update;
  if not found then raise exception 'ไม่พบเอกสารนี้' using errcode = '22023'; end if;
  if r.status <> 'passed' then raise exception 'เปิดให้แก้ได้เฉพาะเอกสารที่ผ่านแล้ว' using errcode = '22023'; end if;
  if length(coalesce(v_note, '')) < 3 or length(v_note) > 1000 then raise exception 'ใส่เหตุผลที่เปิดให้แก้' using errcode = '22023'; end if;
  update public.lp_plans set status = 'returned', check_note = v_note, log = private.lp_log(log, 'reopen', v_note), updated_at = now() where id = p_id;
  perform private.push_notify(array[r.user_id], private.lp_kind_th(r.kind) || ': ผู้ดูแลเปิดให้แก้', 'ภาค ' || r.term || ' · ดูเหตุผลแล้วส่งใหม่', '#/lp', 'lp-checked');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.lp_settings_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_term text := btrim(coalesce(p->>'term', '')); v_pd date; v_qd date;
begin
  if auth.uid() is null or not private.acad_admin() then raise exception 'เฉพาะผู้ดูแล THK-Academic' using errcode = '42501'; end if;
  if v_term !~ '^[12]/25[0-9]{2}$' then raise exception 'ภาคเรียนไม่ถูกต้อง (เช่น 2/2569)' using errcode = '22023'; end if;
  begin v_pd := nullif(p->>'plan_due', '')::date; v_qd := nullif(p->>'post_due', '')::date;
  exception when others then raise exception 'วันที่ไม่ถูกต้อง' using errcode = '22023'; end;
  update public.lp_settings set term = v_term, plan_due = v_pd, post_due = v_qd,
    remind = case when p ? 'remind' then coalesce((p->>'remind')::boolean, remind) else remind end,
    by_name = (select coalesce(name, email) from public.profiles where id = auth.uid()), updated_at = now() where id = 1;
  return jsonb_build_object('ok', true);
end $$;

drop function public.lp_overview(int);
create or replace function public.lp_overview(p_term text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (select auth.uid() u, private.acad_admin() or private.my_role() = 'executive' all_ok),
  depts as (select c.dept from public.lp_checkers c, me where c.user_id = me.u),
  people as (
    select sp.user_id, coalesce(pr.name, pr.email) name, sp.dept from public.ss_people sp join public.profiles pr on pr.id = sp.user_id
     where sp.dept is not null and pr.role not in ('pending', 'parent', 'security')
    union
    select distinct pl.user_id, pl.name, pl.dept from public.lp_plans pl where pl.term = p_term
      and not exists (select 1 from public.ss_people sp where sp.user_id = pl.user_id and sp.dept is not null))
  select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', x.name, 'dept', x.dept,
           'plan_id', a.id, 'status', coalesce(a.status, 'none'), 'sent_at', a.sent_at, 'checked_at', a.checked_at, 'files', coalesce(jsonb_array_length(a.files), 0),
           'post_id', b.id, 'post_status', coalesce(b.status, 'none'), 'post_sent_at', b.sent_at, 'post_checked_at', b.checked_at, 'post_files', coalesce(jsonb_array_length(b.files), 0))
           order by x.dept nulls last, x.name), '[]'::jsonb)
    from people x cross join me
    left join public.lp_plans a on a.user_id = x.user_id and a.term = p_term and a.kind = 'plan'
    left join public.lp_plans b on b.user_id = x.user_id and b.term = p_term and b.kind = 'post'
   where coalesce(private.is_staff(), false) and (me.all_ok or x.dept in (select dept from depts)) $$;
revoke all on function public.lp_overview(text) from public, anon;
grant execute on function public.lp_overview(text) to authenticated;

create or replace function public.lp_inbox() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when coalesce(private.is_staff(), false) then jsonb_build_object(
    'wait', (select count(*) from public.lp_plans pl, public.lp_settings s
              where s.id = 1 and pl.term = s.term and pl.status = 'sent' and auth.uid() = any(private.lp_route(pl.dept, pl.user_id))),
    'returned', exists (select 1 from public.lp_plans pl, public.lp_settings s where s.id = 1 and pl.term = s.term and pl.user_id = auth.uid() and pl.status = 'returned'))
  else null end $$;

create or replace function private.lp_remind_due() returns int
language plpgsql security definer set search_path = '' as $$
declare s public.lp_settings; v_today date := (now() at time zone 'Asia/Bangkok')::date; k text; v_due date; v_left int; v_to uuid[]; v_total int := 0;
begin
  select * into s from public.lp_settings where id = 1;
  if not s.remind then return 0; end if;
  foreach k in array array['plan', 'post'] loop
    v_due := case when k = 'plan' then s.plan_due else s.post_due end;
    continue when v_due is null;
    v_left := v_due - v_today;
    continue when v_left not in (7, 3, 1, 0);
    continue when exists (select 1 from private.lp_reminded where day = v_today and kind = k);
    v_to := array(select sp.user_id from public.ss_people sp join public.profiles pr on pr.id = sp.user_id
                   where sp.dept is not null and pr.role not in ('pending', 'parent', 'security', 'executive')
                     and not exists (select 1 from public.lp_plans pl where pl.user_id = sp.user_id and pl.term = s.term and pl.kind = k and pl.status in ('sent', 'passed')));
    insert into private.lp_reminded (day, kind, people) values (v_today, k, coalesce(array_length(v_to, 1), 0));
    if coalesce(array_length(v_to, 1), 0) > 0 then
      perform private.push_notify(v_to, private.lp_kind_th(k) || ': ' || case when v_left = 0 then 'วันนี้ครบกำหนดส่ง' else 'อีก ' || v_left || ' วันครบกำหนดส่ง' end,
        'ภาคเรียน ' || s.term || ' · กำหนดส่ง ' || to_char(v_due, 'DD/MM/') || (extract(year from v_due)::int + 543) || ' · คุณยังไม่ได้ส่ง', '#/lp', 'lp-remind');
    end if;
    v_total := v_total + coalesce(array_length(v_to, 1), 0);
  end loop;
  delete from private.lp_reminded where day < v_today - 400;
  return v_total;
end $$;
revoke all on function private.lp_remind_due() from public, anon, authenticated;

-- Drive branch: app by kind, year from the term, file ภาค<n>_<ชื่อครู>_<ไฟล์>.pdf
do $m$
declare d text := pg_get_functiondef('public.drive_sync_target(text,text)'::regprocedure);
  a text := E'    select pl.year, pl.dept, pl.name, (select e->>''name'' from jsonb_array_elements(pl.files) e where e->>''path'' = p_path) fname\n';
  b text := E'    return query select ''แผนการสอน'', c.year::text, coalesce(c.dept, ''ยังไม่ระบุกลุ่มสาระ''),\n      coalesce(c.name, ''ครู'') || ''_''';
begin
  if position(a in d) = 0 or position(b in d) = 0 then raise exception 'drive_sync_target lesson-plans anchors missing'; end if;
  d := replace(d, a, E'    select pl.term, pl.kind, pl.dept, pl.name, (select e->>''name'' from jsonb_array_elements(pl.files) e where e->>''path'' = p_path) fname\n');
  d := replace(d, b, E'    return query select private.lp_kind_th(c.kind), split_part(c.term, ''/'', 2), coalesce(c.dept, ''ยังไม่ระบุกลุ่มสาระ''),\n      ''ภาค'' || split_part(c.term, ''/'', 1) || ''_'' || coalesce(c.name, ''ครู'') || ''_''');
  execute d;
end $m$;
