-- THK-Academic: ส่งแผนการสอนปีละครั้ง (spec docs/superpowers/specs/2026-12-12-lesson-plan-design.md)
-- lp_settings (one row) · lp_checkers (checkers per กลุ่มสาระ) · lp_plans (1 per teacher per year) · bucket lesson-plans (PDF)
-- No FK to profiles on purpose: deleting an account in Student Life must not be blocked, and a plan is evidence.

create table public.lp_settings (
  id int primary key default 1 check (id = 1),
  year int not null check (year between 2560 and 2700),
  due date,
  by_name text,
  updated_at timestamptz not null default now()
);
insert into public.lp_settings (id, year) values (1, 2569);

create table public.lp_checkers (
  dept text not null check (length(dept) between 1 and 80),
  user_id uuid not null,
  by_name text,
  at timestamptz not null default now(),
  primary key (dept, user_id)
);
create index lp_checkers_user on public.lp_checkers (user_id);

create table public.lp_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  name text,
  dept text,
  year int not null check (year between 2560 and 2700),
  files jsonb not null default '[]'::jsonb check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 10),
  note text check (length(note) <= 500),
  status text not null default 'draft' check (status in ('draft', 'sent', 'passed', 'returned')),
  sent_at timestamptz,
  checked_by uuid,
  checked_name text,
  checked_at timestamptz,
  check_note text check (length(check_note) <= 1000),
  log jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, year)
);
create index lp_plans_year_status on public.lp_plans (year, status);
create index lp_plans_dept on public.lp_plans (dept);

alter table public.lp_settings enable row level security;
alter table public.lp_checkers enable row level security;
alter table public.lp_plans enable row level security;
revoke all on public.lp_settings, public.lp_checkers, public.lp_plans from anon, authenticated;
grant select on public.lp_settings, public.lp_checkers, public.lp_plans to authenticated;

create policy "staff read lp settings" on public.lp_settings for select to authenticated using ((select private.is_staff()));
create policy "staff read lp checkers" on public.lp_checkers for select to authenticated using ((select private.is_staff()));
create policy "read lp plans" on public.lp_plans for select to authenticated using (
  user_id = (select auth.uid())
  or (select private.acad_admin())
  or (select private.my_role()) = 'executive'
  or dept in (select c.dept from public.lp_checkers c where c.user_id = (select auth.uid())));
create policy "staff only: lp settings" on public.lp_settings as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff only: lp checkers" on public.lp_checkers as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff only: lp plans" on public.lp_plans as restrictive for select to authenticated using ((select private.is_staff()));

create trigger zz_readonly_guard before insert or update or delete on public.lp_settings for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.lp_checkers for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.lp_plans for each statement execute function private.readonly_guard();

-- who checks a plan: the dept's checkers minus the owner, else THK-Academic admins minus the owner
create or replace function private.lp_route(p_dept text, p_owner uuid) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare v uuid[];
begin
  v := array(select c.user_id from public.lp_checkers c join public.profiles p on p.id = c.user_id
              where c.dept = p_dept and c.user_id <> p_owner and p.role not in ('pending', 'parent', 'security'));
  if coalesce(array_length(v, 1), 0) = 0 then
    v := array(select p.id from public.profiles p
                where coalesce((p.app_access->>'acad_admin')::boolean, false) and p.id <> p_owner and p.role not in ('pending', 'parent', 'security'));
  end if;
  return v;
end $$;
revoke all on function private.lp_route(text, uuid) from public, anon, authenticated;

create or replace function private.lp_log(p_log jsonb, p_action text, p_note text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(p_log, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', now(), 'action', p_action, 'note', nullif(p_note, ''),
    'by', (select coalesce(p.name, p.email) from public.profiles p where p.id = auth.uid()))) $$;
revoke all on function private.lp_log(jsonb, text, text) from public, anon, authenticated;

-- save my plan of the current year (create on first call); files must be my own PDFs in this plan's folder
create or replace function public.lp_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_year int; r public.lp_plans; f jsonb; v_note text;
begin
  if v_me is null or not coalesce(private.is_staff(), false) or private.my_role() = 'executive' then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  select s.year into v_year from public.lp_settings s where s.id = 1;
  insert into public.lp_plans (user_id, name, dept, year)
  values (v_me, (select coalesce(pr.name, pr.email) from public.profiles pr where pr.id = v_me), (select sp.dept from public.ss_people sp where sp.user_id = v_me), v_year)
  on conflict (user_id, year) do nothing;
  select * into r from public.lp_plans where user_id = v_me and year = v_year for update;
  if p ? 'files' or p ? 'note' then
    if r.status not in ('draft', 'returned') then raise exception 'แผนนี้ส่งแล้ว แก้ไม่ได้ระหว่างรอตรวจ / หลังผ่าน' using errcode = '42501'; end if;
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
  if not found or r.user_id <> auth.uid() then raise exception 'ไม่พบแผนนี้' using errcode = '42501'; end if;
  if r.status not in ('draft', 'returned') then raise exception 'แผนนี้ส่งไปแล้ว' using errcode = '22023'; end if;
  if jsonb_array_length(r.files) = 0 then raise exception 'แนบไฟล์ PDF ก่อนส่ง' using errcode = '22023'; end if;
  select sp.dept into v_dept from public.ss_people sp where sp.user_id = r.user_id;
  update public.lp_plans set status = 'sent', sent_at = now(), dept = v_dept,
    name = (select coalesce(pr.name, pr.email) from public.profiles pr where pr.id = r.user_id),
    log = private.lp_log(log, 'send', null), updated_at = now() where id = p_id;
  v_to := private.lp_route(v_dept, r.user_id);
  if coalesce(array_length(v_to, 1), 0) > 0 then
    perform private.push_notify(v_to, 'แผนการสอน: มีแผนรอคุณตรวจ', coalesce(v_dept, 'ยังไม่ระบุกลุ่มสาระ'), '#/lp?tab=check', 'lp-sent');
  end if;
  return jsonb_build_object('ok', true, 'checkers', coalesce(array_length(v_to, 1), 0));
end $$;

create or replace function public.lp_check(p_id uuid, p_ok boolean, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.lp_plans; v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_name text;
begin
  select * into r from public.lp_plans where id = p_id for update;
  if not found then raise exception 'ไม่พบแผนนี้' using errcode = '42501'; end if;
  if r.user_id = auth.uid() or not (auth.uid() = any(private.lp_route(r.dept, r.user_id)) or private.acad_admin()) then
    raise exception 'คุณไม่ได้เป็นผู้ตรวจแผนนี้' using errcode = '42501'; end if;
  if r.status <> 'sent' then raise exception 'แผนนี้ตรวจไปแล้ว' using errcode = '40001'; end if;
  if not p_ok and length(coalesce(v_note, '')) < 3 then raise exception 'ใส่เหตุผลที่ส่งกลับ' using errcode = '22023'; end if;
  if length(v_note) > 1000 then raise exception 'ข้อเสนอแนะยาวเกิน 1000 ตัวอักษร' using errcode = '22023'; end if;
  select coalesce(pr.name, pr.email) into v_name from public.profiles pr where pr.id = auth.uid();
  update public.lp_plans set status = case when p_ok then 'passed' else 'returned' end, checked_by = auth.uid(), checked_name = v_name,
    checked_at = now(), check_note = v_note, log = private.lp_log(log, case when p_ok then 'pass' else 'return' end, v_note), updated_at = now()
   where id = p_id;
  perform private.push_notify(array[r.user_id], case when p_ok then 'แผนการสอน: ผ่านแล้ว' else 'แผนการสอน: ส่งกลับให้แก้' end,
    case when p_ok then 'ผู้ตรวจ ' || coalesce(v_name, '') else 'ดูข้อเสนอแนะแล้วส่งใหม่' end, '#/lp', 'lp-checked');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.lp_reopen(p_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.lp_plans; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not private.acad_admin() then raise exception 'เฉพาะผู้ดูแล THK-Academic' using errcode = '42501'; end if;
  select * into r from public.lp_plans where id = p_id for update;
  if not found then raise exception 'ไม่พบแผนนี้' using errcode = '22023'; end if;
  if r.status <> 'passed' then raise exception 'เปิดให้แก้ได้เฉพาะแผนที่ผ่านแล้ว' using errcode = '22023'; end if;
  if length(coalesce(v_note, '')) < 3 or length(v_note) > 1000 then raise exception 'ใส่เหตุผลที่เปิดให้แก้' using errcode = '22023'; end if;
  update public.lp_plans set status = 'returned', check_note = v_note, log = private.lp_log(log, 'reopen', v_note), updated_at = now() where id = p_id;
  perform private.push_notify(array[r.user_id], 'แผนการสอน: ผู้ดูแลเปิดให้แก้', 'ดูเหตุผลแล้วส่งใหม่', '#/lp', 'lp-checked');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.lp_checker_set(p_dept text, p_user uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_me text; v_dept text := btrim(coalesce(p_dept, ''));
begin
  if auth.uid() is null or not private.acad_admin() then raise exception 'เฉพาะผู้ดูแล THK-Academic' using errcode = '42501'; end if;
  if length(v_dept) not between 1 and 80 then raise exception 'กลุ่มสาระไม่ถูกต้อง' using errcode = '22023'; end if;
  select coalesce(name, email) into v_name from public.profiles where id = p_user and role not in ('pending', 'parent', 'security');
  if v_name is null then raise exception 'ไม่พบบัญชีครูนี้' using errcode = '22023'; end if;
  select coalesce(name, email) into v_me from public.profiles where id = auth.uid();
  if p_on then insert into public.lp_checkers (dept, user_id, by_name) values (v_dept, p_user, v_me) on conflict do nothing;
  else delete from public.lp_checkers where dept = v_dept and user_id = p_user; end if;
  insert into public.registry_history (student_id, action, detail)
  values (null, 'ผู้ตรวจแผนการสอน', case when p_on then 'ให้ ' else 'เอาออก ' end || v_name || ' · ' || v_dept || ' (THK-Academic)');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.lp_settings_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_year int; v_due date;
begin
  if auth.uid() is null or not private.acad_admin() then raise exception 'เฉพาะผู้ดูแล THK-Academic' using errcode = '42501'; end if;
  begin v_year := (p->>'year')::int; v_due := nullif(p->>'due', '')::date;
  exception when others then raise exception 'ข้อมูลไม่ถูกต้อง' using errcode = '22023'; end;
  if v_year is null or v_year not between 2560 and 2700 then raise exception 'ปีการศึกษาไม่ถูกต้อง (พ.ศ.)' using errcode = '22023'; end if;
  update public.lp_settings set year = v_year, due = v_due, by_name = (select coalesce(name, email) from public.profiles where id = auth.uid()), updated_at = now() where id = 1;
  return jsonb_build_object('ok', true);
end $$;

-- overview: every teacher with a กลุ่มสาระ (ss_people) + every plan owner of the year; checkers see their depts, admins / executives all
create or replace function public.lp_overview(p_year int) returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (select auth.uid() u, private.acad_admin() or private.my_role() = 'executive' all_ok),
  depts as (select c.dept from public.lp_checkers c, me where c.user_id = me.u),
  people as (
    select sp.user_id, coalesce(pr.name, pr.email) name, sp.dept from public.ss_people sp join public.profiles pr on pr.id = sp.user_id
     where sp.dept is not null and pr.role not in ('pending', 'parent', 'security')
    union
    select pl.user_id, pl.name, pl.dept from public.lp_plans pl where pl.year = p_year
      and not exists (select 1 from public.ss_people sp where sp.user_id = pl.user_id and sp.dept is not null))
  select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', x.name, 'dept', x.dept, 'plan_id', pl.id,
           'status', coalesce(pl.status, 'none'), 'sent_at', pl.sent_at, 'checked_at', pl.checked_at, 'files', coalesce(jsonb_array_length(pl.files), 0))
           order by x.dept nulls last, x.name), '[]'::jsonb)
    from people x cross join me
    left join public.lp_plans pl on pl.user_id = x.user_id and pl.year = p_year
   where coalesce(private.is_staff(), false) and (me.all_ok or x.dept in (select dept from depts)) $$;

-- bell / home: plans waiting on me, and whether my own plan was sent back
create or replace function public.lp_inbox() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when coalesce(private.is_staff(), false) then jsonb_build_object(
    'wait', (select count(*) from public.lp_plans pl, public.lp_settings s
              where s.id = 1 and pl.year = s.year and pl.status = 'sent' and auth.uid() = any(private.lp_route(pl.dept, pl.user_id))),
    'returned', exists (select 1 from public.lp_plans pl, public.lp_settings s where s.id = 1 and pl.year = s.year and pl.user_id = auth.uid() and pl.status = 'returned'))
  else null end $$;

revoke all on function public.lp_save(jsonb), public.lp_send(uuid), public.lp_check(uuid, boolean, text), public.lp_reopen(uuid, text),
  public.lp_checker_set(text, uuid, boolean), public.lp_settings_save(jsonb), public.lp_overview(int), public.lp_inbox() from public, anon;
grant execute on function public.lp_save(jsonb), public.lp_send(uuid), public.lp_check(uuid, boolean, text), public.lp_reopen(uuid, text),
  public.lp_checker_set(text, uuid, boolean), public.lp_settings_save(jsonb), public.lp_overview(int), public.lp_inbox() to authenticated;

-- ---------- files: private bucket, PDF only, 20 MB ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('lesson-plans', 'lesson-plans', false, 20971520, array['application/pdf']);
create or replace function private.lp_upload_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select pl.user_id = auth.uid() and pl.status in ('draft', 'returned')
                     from public.lp_plans pl where pl.id = private.as_uuid(split_part(p_name, '/', 1))), false)
     and split_part(p_name, '/', 2) ~ '^[a-z0-9-]{1,40}\.pdf$'
     and (select count(*) from storage.objects o where o.bucket_id = 'lesson-plans' and o.owner = auth.uid() and o.created_at > now() - interval '1 day') < 50 $$;
revoke all on function private.lp_upload_ok(text) from public, anon;
grant execute on function private.lp_upload_ok(text) to authenticated;
-- read = may read the plan (lp_plans' own RLS runs inside this subquery as the caller)
create policy "lesson plans read" on storage.objects for select to authenticated
  using (bucket_id = 'lesson-plans' and exists (select 1 from public.lp_plans pl where pl.id = private.as_uuid(split_part(name, '/', 1))));
create policy "lesson plans upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'lesson-plans' and private.lp_upload_ok(name));
create policy "lesson plans delete" on storage.objects for delete to authenticated
  using (bucket_id = 'lesson-plans' and owner = (select auth.uid()) and private.lp_upload_ok(name));

-- ---------- Drive: แผนการสอน/<ปี>/<กลุ่มสาระ>/<ชื่อครู>_<ชื่อไฟล์เดิม>.pdf ----------
do $m$
declare d text := pg_get_functiondef('public.drive_sync_target(text,text)'::regprocedure);
  a text := E'\n  end if;\nend';
  ins text := E'\n  elsif p_bucket = ''lesson-plans'' then\n'
    || E'    select pl.year, pl.dept, pl.name, (select e->>''name'' from jsonb_array_elements(pl.files) e where e->>''path'' = p_path) fname\n'
    || E'      into c from public.lp_plans pl where pl.id::text = split_part(p_path, ''/'', 1);\n'
    || E'    if not found or c.fname is null then return; end if;\n'
    || E'    return query select ''แผนการสอน'', c.year::text, coalesce(c.dept, ''ยังไม่ระบุกลุ่มสาระ''),\n'
    || E'      coalesce(c.name, ''ครู'') || ''_'' || regexp_replace(regexp_replace(c.fname, ''[\\\\/:*?"<>|]'', ''_'', ''g''), ''(?i)\\.pdf$'', '''') || ''.pdf'', false;';
  d2 text := pg_get_functiondef('private.drive_retry_list(integer)'::regprocedure);
  p text;
begin
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'drive_sync_target anchor not found once'; end if;
  execute replace(d, a, ins || a);
  if position('''veh-files'')' in d2) = 0 then raise exception 'drive_retry_list anchor missing'; end if;
  execute replace(d2, '''veh-files'')', '''veh-files'',''lesson-plans'')');
  select pg_get_functiondef(pr.oid) into p from pg_proc pr join pg_namespace n on n.oid = pr.pronamespace where n.nspname = 'private' and pr.proname = 'push_notify';
  if position('(sv|tt|sub|admins|academic)' in p) = 0 then raise exception 'push_notify regex anchor missing'; end if;
  execute replace(p, '(sv|tt|sub|admins|academic)', '(sv|tt|sub|lp|admins|academic)');
end $m$;
