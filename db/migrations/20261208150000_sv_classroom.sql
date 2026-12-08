-- THK-Academic · นิเทศบรรยากาศห้องเรียน (รอบที่ 1)
-- design: THK-Academic/docs/superpowers/specs/2026-12-08-supervision-classroom-design.md (owner approved 8 Dec 2026)
-- Same project + accounts as Student Life. Every write through the sv_* RPCs below; tables are select-only.

-- ---------- tables ----------
create table public.sv_rooms (
  code text primary key check (length(code) between 1 and 20 and code = btrim(code)),
  building text check (length(building) <= 100),
  name text check (length(name) <= 100),
  homes text[] not null default '{}',          -- home classes of this room, e.g. {1/1,4/1}; empty = special room
  active boolean not null default true,
  updated_at timestamptz not null default now());

create table public.sv_settings (
  id int primary key check (id = 1),
  open_from date not null, open_to date not null,
  term text not null check (term ~ '^[12]/25[0-9]{2}$'),
  year int not null,
  form jsonb not null, advice jsonb not null, positions jsonb not null,
  by_name text, updated_at timestamptz not null default now());

create table public.sv_roles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  role text not null default 'leader' check (role = 'leader'),
  by_name text, at timestamptz not null default now());

create table public.sv_room_checks (
  id uuid primary key,
  room_code text not null references public.sv_rooms(code) on update cascade,
  building text, room_name text,
  homes text[] not null default '{}',          -- snapshot at the time of the check
  at_date date not null, at_time time,
  term text not null,
  position text not null,
  items jsonb not null,                        -- [{id,title,ok,picks:[{id,label,ok,count,unit,other}]}] (text copied from the form)
  advice jsonb not null default '[]',          -- [{id,label}]
  advice_note text,
  photos text[] not null default '{}',
  status text not null check (status in ('ok','open','fixed','cancelled')),
  fixed_by uuid, fixed_name text, fixed_at timestamptz, fixed_note text, fixed_photos text[],
  cancel_note text,
  log jsonb not null default '[]',
  by_user uuid not null references public.profiles(id),
  by_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create index sv_room_checks_date on public.sv_room_checks (at_date desc);
create index sv_room_checks_room on public.sv_room_checks (room_code);
create index sv_room_checks_by on public.sv_room_checks (by_user);
create index sv_room_checks_homes on public.sv_room_checks using gin (homes);

alter table public.sv_rooms enable row level security;
alter table public.sv_settings enable row level security;
alter table public.sv_roles enable row level security;
alter table public.sv_room_checks enable row level security;
revoke all on public.sv_rooms, public.sv_settings, public.sv_roles, public.sv_room_checks from anon, authenticated;
grant select on public.sv_rooms, public.sv_settings, public.sv_roles, public.sv_room_checks to authenticated;

create trigger zz_readonly_guard before insert or update or delete on public.sv_rooms for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.sv_settings for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.sv_roles for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.sv_room_checks for each statement execute function private.readonly_guard();

-- ---------- helpers ----------
-- leader = admin or ticked "ผู้บริหาร (นิเทศ)" (any approved staff role)
create or replace function private.sv_leader() returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce(private.is_staff() and (private.is_admin()
    or exists (select 1 from public.sv_roles r where r.user_id = auth.uid())), false) $$;
-- reads every check: leaders + executives
create or replace function private.sv_all() returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce(private.sv_leader() or private.my_role() = 'executive', false) $$;
-- may record a check: approved staff, executives only when leader
create or replace function private.sv_writer() returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce(private.is_staff() and (private.my_role() <> 'executive' or private.sv_leader()), false) $$;
-- my home classes as 'g/r'
create or replace function private.sv_my_homes() returns text[] language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(t.grade || '/' || t.room), '{}') from public.teacher_rooms t where t.user_id = auth.uid() $$;
-- may mark fixed: leader, the supervisor, or a homeroom teacher of the room
create or replace function private.sv_can_fix(p_by uuid, p_homes text[]) returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce(private.sv_writer() and (private.sv_leader() or p_by = auth.uid() or p_homes && private.sv_my_homes()), false) $$;
create or replace function private.sv_today() returns date language sql stable set search_path to '' as $$
  select (now() at time zone 'Asia/Bangkok')::date $$;
revoke all on function private.sv_leader(), private.sv_all(), private.sv_writer(), private.sv_my_homes(), private.sv_can_fix(uuid, text[]), private.sv_today() from public, anon;
grant execute on function private.sv_leader(), private.sv_all(), private.sv_writer(), private.sv_my_homes(), private.sv_can_fix(uuid, text[]), private.sv_today() to authenticated;

-- ---------- read policies ----------
create policy "staff read sv rooms" on public.sv_rooms for select to authenticated using ((select private.is_staff()));
create policy "staff read sv settings" on public.sv_settings for select to authenticated using ((select private.is_staff()));
create policy "own or admin read sv roles" on public.sv_roles for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "read sv room checks" on public.sv_room_checks for select to authenticated
  using ((select private.sv_all()) or by_user = (select auth.uid()) or homes && (select private.sv_my_homes()));
create policy "staff only: sv rooms" on public.sv_rooms as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff only: sv settings" on public.sv_settings as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff only: sv roles" on public.sv_roles as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff only: sv room checks" on public.sv_room_checks as restrictive for select to authenticated using ((select private.is_staff()));

-- executives who are leaders may write the check table (the rest of Student Life stays read-only for them)
do $m$
declare d text := pg_get_functiondef('private.readonly_guard()'::regprocedure);
  a text := 'or (tg_table_name = ''behavior_inquiries'' and tg_op = ''UPDATE''))';
begin
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'readonly_guard anchor not found once'; end if;
  execute replace(d, a, 'or (tg_table_name = ''behavior_inquiries'' and tg_op = ''UPDATE'')
              or (tg_table_name = ''sv_room_checks'' and private.sv_leader()))');
end $m$;

-- ---------- record a check ----------
create or replace function public.sv_room_save(p jsonb) returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  v_id uuid; v_s public.sv_settings; v_r public.sv_rooms; v_date date; v_time time; v_pos text := btrim(coalesce(p->>'position', ''));
  v_today date := private.sv_today(); v_items jsonb := '[]'; v_a jsonb; v_o jsonb; v_pk jsonb; v_picks jsonb; v_out jsonb;
  v_bad boolean := false; v_abad boolean; v_cnt int; v_other text; v_adv jsonb := '[]'; v_note text; v_name text; v_ex record; v_ids text[];
  v_to uuid[];
begin
  if not private.sv_writer() then raise exception 'เฉพาะบุคลากรที่อนุมัติแล้ว' using errcode = '42501'; end if;
  begin v_id := (p->>'id')::uuid; exception when others then v_id := null; end;
  if v_id is null then raise exception 'ข้อมูลไม่ครบ (id)'; end if;
  select c.by_user into v_ex from public.sv_room_checks c where c.id = v_id;
  if found then
    if v_ex.by_user = auth.uid() then return v_id; end if;   -- same save sent again
    raise exception 'รหัสรายการซ้ำ' using errcode = '42501';
  end if;
  select * into v_s from public.sv_settings where id = 1;
  if not found then raise exception 'ยังไม่ได้ตั้งค่าแบบนิเทศ'; end if;
  if not private.is_admin() and (v_today < v_s.open_from or v_today > v_s.open_to) then
    raise exception 'ยังไม่เปิด / ปิดการนิเทศแล้ว (เปิด % ถึง %)', v_s.open_from, v_s.open_to; end if;
  select * into v_r from public.sv_rooms where code = p->>'room' and active;
  if not found then raise exception 'ไม่พบห้องนี้ในรายชื่อห้องที่นิเทศ'; end if;
  begin v_date := (p->>'date')::date; v_time := nullif(p->>'time', '')::time; exception when others then raise exception 'วันที่หรือเวลาไม่ถูกต้อง'; end;
  if v_date is null or v_date > v_today or v_date < v_today - 7 then raise exception 'วันที่นิเทศต้องเป็นวันนี้หรือย้อนหลังไม่เกิน 7 วัน'; end if;
  if v_pos = '' or not (v_s.positions ? v_pos) then raise exception 'เลือกตำแหน่งผู้นิเทศ'; end if;

  for v_a in select x from jsonb_array_elements(v_s.form) x loop
    v_picks := p->'picks'->(v_a->>'id');
    if v_picks is null or jsonb_typeof(v_picks) <> 'array' or jsonb_array_length(v_picks) = 0 then
      raise exception 'ยังไม่ได้เลือกด้าน "%"', v_a->>'title'; end if;
    if jsonb_array_length(v_picks) > 30 then raise exception 'เลือกมากเกินไป'; end if;
    select array_agg(x->>'id') into v_ids from jsonb_array_elements(v_picks) x;
    if (select count(distinct u) from unnest(v_ids) u) <> cardinality(v_ids) then raise exception 'เลือกตัวเลือกซ้ำ'; end if;
    v_out := '[]'; v_abad := false;
    for v_pk in select x from jsonb_array_elements(v_picks) x loop
      v_o := null;
      select x into v_o from jsonb_array_elements(v_a->'options') x where x->>'id' = v_pk->>'id';
      if v_o is null then raise exception 'ตัวเลือกไม่ถูกต้อง (แบบนิเทศอาจถูกแก้) โหลดหน้าใหม่แล้วลองอีกครั้ง'; end if;
      v_cnt := null; v_other := null;
      if nullif(v_o->>'count_unit', '') is not null then
        begin v_cnt := (v_pk->>'count')::int; exception when others then v_cnt := null; end;
        if v_cnt is null or v_cnt < 1 or v_cnt > 99 then raise exception 'จำนวน "%" ต้องอยู่ระหว่าง 1–99', v_o->>'label'; end if;
      end if;
      if coalesce((v_o->>'other')::boolean, false) then
        v_other := btrim(coalesce(v_pk->>'other', ''));
        if v_other = '' then raise exception 'ระบุรายละเอียด "อื่น ๆ" ในด้าน "%"', v_a->>'title'; end if;
        if length(v_other) > 300 then raise exception 'รายละเอียด "อื่น ๆ" ยาวเกิน 300 ตัวอักษร'; end if;
      end if;
      if not coalesce((v_o->>'ok')::boolean, false) then v_abad := true; end if;
      v_out := v_out || jsonb_build_object('id', v_o->>'id', 'label', v_o->>'label', 'ok', coalesce((v_o->>'ok')::boolean, false),
        'count', v_cnt, 'unit', nullif(v_o->>'count_unit', ''), 'other', v_other);
      v_o := null;
    end loop;
    if v_abad then v_bad := true; end if;
    v_items := v_items || jsonb_build_object('id', v_a->>'id', 'title', v_a->>'title', 'ok', not v_abad, 'picks', v_out);
  end loop;

  if jsonb_typeof(coalesce(p->'advice', '[]')) <> 'array' then raise exception 'ข้อเสนอแนะไม่ถูกต้อง'; end if;
  for v_pk in select x from jsonb_array_elements(coalesce(p->'advice', '[]')) x loop
    v_o := null;
    select x into v_o from jsonb_array_elements(v_s.advice) x where x->>'id' = v_pk #>> '{}';
    if v_o is null then raise exception 'ข้อเสนอแนะไม่ถูกต้อง โหลดหน้าใหม่แล้วลองอีกครั้ง'; end if;
    if not v_adv @> jsonb_build_array(jsonb_build_object('id', v_o->>'id')) then
      v_adv := v_adv || jsonb_build_object('id', v_o->>'id', 'label', v_o->>'label'); end if;
    v_o := null;
  end loop;
  v_note := nullif(btrim(coalesce(p->>'advice_note', '')), '');
  if length(v_note) > 1000 then raise exception 'ข้อเสนอแนะเพิ่มเติมยาวเกิน 1000 ตัวอักษร'; end if;

  select coalesce(nullif(pr.name, ''), pr.email) into v_name from public.profiles pr where pr.id = auth.uid();
  insert into public.sv_room_checks (id, room_code, building, room_name, homes, at_date, at_time, term, position, items, advice, advice_note,
    status, log, by_user, by_name)
  values (v_id, v_r.code, v_r.building, v_r.name, v_r.homes, v_date, v_time, v_s.term, v_pos, v_items, v_adv, v_note,
    case when v_bad then 'open' else 'ok' end,
    jsonb_build_array(jsonb_build_object('at', now(), 'action', 'save', 'by', v_name)), auth.uid(), v_name)
  on conflict (id) do nothing;

  if v_bad and cardinality(v_r.homes) > 0 then
    select array_agg(distinct t.user_id) into v_to from public.teacher_rooms t
     where (t.grade || '/' || t.room) = any(v_r.homes) and t.user_id <> auth.uid();
    if cardinality(v_to) > 0 then
      begin
        perform private.push_notify(v_to, 'นิเทศห้องเรียน: พบเรื่องที่ต้องปรับปรุง', 'ห้อง ' || v_r.code, '#/sv/' || v_id, 'sv-issue');
      exception when others then null;   -- a failed notice never blocks the save
      end;
    end if;
  end if;
  return v_id;
end $$;

-- attach photos after the save (retry-safe): author, within 7 days, files already uploaded under <id>/p-*.jpg
create or replace function public.sv_room_photos(p_id uuid, p_paths text[]) returns text
language plpgsql security definer set search_path to '' as $$
declare v_c public.sv_room_checks; v_all text[];
begin
  select * into v_c from public.sv_room_checks where id = p_id for update;
  if not found or v_c.by_user <> auth.uid() or not private.sv_writer() then raise exception 'แนบรูปได้เฉพาะผู้นิเทศของใบนี้' using errcode = '42501'; end if;
  if v_c.status = 'cancelled' or v_c.at_date < private.sv_today() - 7 then raise exception 'ใบนี้แก้รูปไม่ได้แล้ว'; end if;
  if exists (select 1 from unnest(coalesce(p_paths, '{}')) u
              where u !~ ('^' || p_id::text || '/p-[A-Za-z0-9_-]{1,40}\.jpg$')
                 or not exists (select 1 from storage.objects o where o.bucket_id = 'sv-photos' and o.name = u and o.owner = auth.uid())) then
    raise exception 'ไฟล์รูปไม่ถูกต้อง'; end if;
  select array_agg(distinct x) into v_all from unnest(v_c.photos || coalesce(p_paths, '{}')) x;
  if cardinality(v_all) > 6 then raise exception 'แนบรูปได้ไม่เกิน 6 รูป'; end if;
  update public.sv_room_checks set photos = coalesce(v_all, '{}'), updated_at = now() where id = p_id;
  return 'ok';
end $$;

-- mark a problem fixed
create or replace function public.sv_room_fix(p_id uuid, p_note text, p_photos text[]) returns text
language plpgsql security definer set search_path to '' as $$
declare v_c public.sv_room_checks; v_note text := btrim(coalesce(p_note, '')); v_name text;
begin
  select * into v_c from public.sv_room_checks where id = p_id for update;
  if not found or not private.sv_can_fix(v_c.by_user, v_c.homes) then raise exception 'ไม่มีสิทธิ์บันทึกการแก้ไขของห้องนี้' using errcode = '42501'; end if;
  if v_c.status <> 'open' then raise exception 'ใบนี้ไม่มีเรื่องที่รอแก้ไข'; end if;
  if length(v_note) < 3 or length(v_note) > 1000 then raise exception 'เขียนว่าแก้ไขอะไรไปแล้ว (3–1000 ตัวอักษร)'; end if;
  if cardinality(coalesce(p_photos, '{}')) > 6 then raise exception 'แนบรูปได้ไม่เกิน 6 รูป'; end if;
  if exists (select 1 from unnest(coalesce(p_photos, '{}')) u
              where u !~ ('^' || p_id::text || '/fix-[A-Za-z0-9_-]{1,40}\.jpg$')
                 or not exists (select 1 from storage.objects o where o.bucket_id = 'sv-photos' and o.name = u and o.owner = auth.uid())) then
    raise exception 'ไฟล์รูปไม่ถูกต้อง'; end if;
  select coalesce(nullif(pr.name, ''), pr.email) into v_name from public.profiles pr where pr.id = auth.uid();
  update public.sv_room_checks set status = 'fixed', fixed_by = auth.uid(), fixed_name = v_name, fixed_at = now(), fixed_note = v_note,
    fixed_photos = coalesce(p_photos, '{}'), updated_at = now(),
    log = log || jsonb_build_object('at', now(), 'action', 'fix', 'by', v_name, 'note', v_note)
   where id = p_id;
  if v_c.by_user <> auth.uid() then
    begin
      perform private.push_notify(array[v_c.by_user], 'นิเทศห้องเรียน: แก้ไขแล้ว', 'ห้อง ' || v_c.room_code, '#/sv/' || p_id, 'sv-fixed');
    exception when others then null; end;
  end if;
  return 'ok';
end $$;

-- admin cancels a wrong check (no delete: it is evidence)
create or replace function public.sv_room_cancel(p_id uuid, p_note text) returns text
language plpgsql security definer set search_path to '' as $$
declare v_note text := btrim(coalesce(p_note, '')); v_name text;
begin
  if not private.is_admin() then raise exception 'เฉพาะผู้ดูแลระบบ' using errcode = '42501'; end if;
  if length(v_note) < 3 or length(v_note) > 500 then raise exception 'ใส่เหตุผลที่ยกเลิก (3–500 ตัวอักษร)'; end if;
  select coalesce(nullif(pr.name, ''), pr.email) into v_name from public.profiles pr where pr.id = auth.uid();
  update public.sv_room_checks set status = 'cancelled', cancel_note = v_note, updated_at = now(),
    log = log || jsonb_build_object('at', now(), 'action', 'cancel', 'by', v_name, 'note', v_note)
   where id = p_id and status <> 'cancelled';
  if not found then raise exception 'ไม่พบใบนี้ หรือยกเลิกไปแล้ว'; end if;
  return 'ok';
end $$;

-- admin: settings (period, term, form, advice, positions)
create or replace function public.sv_settings_save(p jsonb) returns text
language plpgsql security definer set search_path to '' as $$
declare v_a jsonb; v_o jsonb; v_from date; v_to date; v_name text; v_ids text[];
begin
  if not private.is_admin() then raise exception 'เฉพาะผู้ดูแลระบบ' using errcode = '42501'; end if;
  begin v_from := (p->>'open_from')::date; v_to := (p->>'open_to')::date; exception when others then raise exception 'วันที่ไม่ถูกต้อง'; end;
  if v_from is null or v_to is null or v_from > v_to then raise exception 'ช่วงเปิด–ปิดไม่ถูกต้อง'; end if;
  if coalesce(p->>'term', '') !~ '^[12]/25[0-9]{2}$' then raise exception 'ภาคเรียนต้องเป็นแบบ 2/2569'; end if;
  if jsonb_typeof(p->'form') <> 'array' or jsonb_array_length(p->'form') not between 1 and 10 then raise exception 'แบบนิเทศต้องมี 1–10 ด้าน'; end if;
  select array_agg(x->>'id') into v_ids from jsonb_array_elements(p->'form') x;
  if (select count(distinct u) from unnest(v_ids) u where u ~ '^[a-z0-9]{1,12}$') <> cardinality(v_ids) then raise exception 'รหัสด้านซ้ำหรือไม่ถูกต้อง'; end if;
  for v_a in select x from jsonb_array_elements(p->'form') x loop
    if length(btrim(coalesce(v_a->>'title', ''))) not between 1 and 200 then raise exception 'ชื่อด้านต้องมี 1–200 ตัวอักษร'; end if;
    if jsonb_typeof(v_a->'options') <> 'array' or jsonb_array_length(v_a->'options') not between 1 and 30 then raise exception 'แต่ละด้านต้องมี 1–30 ตัวเลือก'; end if;
    select array_agg(x->>'id') into v_ids from jsonb_array_elements(v_a->'options') x;
    if (select count(distinct u) from unnest(v_ids) u where u ~ '^[a-z0-9]{1,12}$') <> cardinality(v_ids) then raise exception 'รหัสตัวเลือกซ้ำหรือไม่ถูกต้อง'; end if;
    for v_o in select x from jsonb_array_elements(v_a->'options') x loop
      if length(btrim(coalesce(v_o->>'label', ''))) not between 1 and 200 or length(coalesce(v_o->>'count_unit', '')) > 20
         or jsonb_typeof(coalesce(v_o->'ok', 'false')) <> 'boolean' or jsonb_typeof(coalesce(v_o->'all', 'false')) <> 'boolean'
         or jsonb_typeof(coalesce(v_o->'other', 'false')) <> 'boolean' then raise exception 'ตัวเลือก "%" ไม่ถูกต้อง', v_o->>'label'; end if;
    end loop;
  end loop;
  if jsonb_typeof(p->'advice') <> 'array' or jsonb_array_length(p->'advice') > 30
     or exists (select 1 from jsonb_array_elements(p->'advice') x where coalesce(x->>'id', '') !~ '^[a-z0-9]{1,12}$' or length(btrim(coalesce(x->>'label', ''))) not between 1 and 300) then
    raise exception 'ข้อเสนอแนะสำเร็จรูปไม่ถูกต้อง'; end if;
  if jsonb_typeof(p->'positions') <> 'array' or jsonb_array_length(p->'positions') not between 1 and 10
     or exists (select 1 from jsonb_array_elements(p->'positions') x where jsonb_typeof(x) <> 'string' or length(btrim(x #>> '{}')) not between 1 and 100) then
    raise exception 'ตำแหน่งผู้นิเทศไม่ถูกต้อง'; end if;
  select coalesce(nullif(pr.name, ''), pr.email) into v_name from public.profiles pr where pr.id = auth.uid();
  update public.sv_settings set open_from = v_from, open_to = v_to, term = p->>'term', year = substr(p->>'term', 3)::int,
    form = p->'form', advice = p->'advice', positions = p->'positions', by_name = v_name, updated_at = now()
   where id = 1;
  return 'ok';
end $$;

-- admin: add / edit / switch off a room
create or replace function public.sv_room_upsert(p jsonb) returns text
language plpgsql security definer set search_path to '' as $$
declare v_code text := btrim(coalesce(p->>'code', '')); v_homes text[];
begin
  if not private.is_admin() then raise exception 'เฉพาะผู้ดูแลระบบ' using errcode = '42501'; end if;
  if length(v_code) not between 1 and 20 then raise exception 'รหัสห้องต้องมี 1–20 ตัวอักษร'; end if;
  select coalesce(array_agg(distinct btrim(x #>> '{}')), '{}') into v_homes from jsonb_array_elements(coalesce(p->'homes', '[]')) x;
  if exists (select 1 from unnest(v_homes) h where h !~ '^[1-6]/[1-9][0-9]?$') then raise exception 'ห้องประจำต้องเป็นแบบ 1/1 ถึง 6/99'; end if;
  if length(coalesce(p->>'building', '')) > 100 or length(coalesce(p->>'name', '')) > 100 then raise exception 'ชื่ออาคาร / ชื่อห้องยาวเกิน'; end if;
  insert into public.sv_rooms (code, building, name, homes, active, updated_at)
  values (v_code, nullif(btrim(p->>'building'), ''), nullif(btrim(p->>'name'), ''), v_homes, coalesce((p->>'active')::boolean, true), now())
  on conflict (code) do update set building = excluded.building, name = excluded.name, homes = excluded.homes,
    active = excluded.active, updated_at = now();
  return 'ok';
end $$;

-- admin: tick / untick "ผู้บริหาร (นิเทศ)"
create or replace function public.sv_role_set(p_user uuid, p_on boolean) returns text
language plpgsql security definer set search_path to '' as $$
declare v_name text;
begin
  if not private.is_admin() then raise exception 'เฉพาะผู้ดูแลระบบ' using errcode = '42501'; end if;
  if p_on then
    if not exists (select 1 from public.profiles pr where pr.id = p_user and pr.role in ('teacher','inspector','grade_head','counselor','admin','executive')) then
      raise exception 'ให้สิทธิ์ได้เฉพาะบุคลากรที่อนุมัติแล้ว'; end if;
    select coalesce(nullif(pr.name, ''), pr.email) into v_name from public.profiles pr where pr.id = auth.uid();
    insert into public.sv_roles (user_id, by_name) values (p_user, v_name) on conflict (user_id) do nothing;
  else
    delete from public.sv_roles where user_id = p_user;
  end if;
  return 'ok';
end $$;

-- names of the homeroom teachers of a room (form hint; profiles are not readable by teachers)
create or replace function public.sv_room_people(p_code text) returns table(home text, name text)
language sql stable security definer set search_path to '' as $$
  select t.grade || '/' || t.room, coalesce(nullif(pr.name, ''), 'ครู')
    from public.sv_rooms r join public.teacher_rooms t on (t.grade || '/' || t.room) = any(r.homes)
    join public.profiles pr on pr.id = t.user_id
   where private.is_staff() and r.code = p_code
   order by t.grade, t.room, pr.name $$;

-- staff list for the leaders tab (admin only)
create or replace function public.sv_staff_list() returns table(id uuid, name text, email text, role text, leader boolean)
language sql stable security definer set search_path to '' as $$
  select pr.id, pr.name, pr.email, pr.role, exists (select 1 from public.sv_roles r where r.user_id = pr.id)
    from public.profiles pr
   where private.is_admin() and pr.role in ('teacher','inspector','grade_head','counselor','admin','executive')
   order by pr.name $$;

revoke all on function public.sv_room_save(jsonb), public.sv_room_photos(uuid, text[]), public.sv_room_fix(uuid, text, text[]),
  public.sv_room_cancel(uuid, text), public.sv_settings_save(jsonb), public.sv_room_upsert(jsonb), public.sv_role_set(uuid, boolean),
  public.sv_room_people(text), public.sv_staff_list() from public, anon;
grant execute on function public.sv_room_save(jsonb), public.sv_room_photos(uuid, text[]), public.sv_room_fix(uuid, text, text[]),
  public.sv_room_cancel(uuid, text), public.sv_settings_save(jsonb), public.sv_room_upsert(jsonb), public.sv_role_set(uuid, boolean),
  public.sv_room_people(text), public.sv_staff_list() to authenticated;

-- ---------- photos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('sv-photos', 'sv-photos', false, 5242880, array['image/jpeg']);
create or replace function private.sv_upload_ok(p_name text) returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce((select
      (split_part(p_name, '/', 2) ~ '^p-[A-Za-z0-9_-]{1,40}\.jpg$' and c.by_user = auth.uid() and private.sv_writer()
        and c.status <> 'cancelled' and c.at_date >= private.sv_today() - 7)
   or (split_part(p_name, '/', 2) ~ '^fix-[A-Za-z0-9_-]{1,40}\.jpg$' and c.status = 'open' and private.sv_can_fix(c.by_user, c.homes))
    from public.sv_room_checks c where c.id = private.as_uuid(split_part(p_name, '/', 1))), false)
    and (select count(*) from storage.objects o where o.bucket_id = 'sv-photos' and o.owner = auth.uid() and o.created_at > now() - interval '1 day') < 100 $$;
revoke all on function private.sv_upload_ok(text) from public, anon;
grant execute on function private.sv_upload_ok(text) to authenticated;
create policy "sv photos read" on storage.objects for select to authenticated
  using (bucket_id = 'sv-photos' and exists (select 1 from public.sv_room_checks c where c.id = private.as_uuid(split_part(name, '/', 1))));
create policy "sv photos upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'sv-photos' and private.sv_upload_ok(name));

-- Drive: นิเทศภายในสถานศึกษา/<year>/นิเทศห้องเรียน ห้อง <code>/<date>_<id8>_<n>.jpg
do $m$
declare d text := pg_get_functiondef('public.drive_sync_target(text,text)'::regprocedure);
  a text := E'\n  end if;\nend';
  ins text := E'\n  elsif p_bucket = ''sv-photos'' then\n    select k.room_code, k.at_date, k.term into c from public.sv_room_checks k where k.id::text = split_part(p_path, ''/'', 1);\n    if not found then return; end if;\n'
    || E'    return query select ''นิเทศภายในสถานศึกษา'', coalesce(substring(c.term from ''(\\d{4})''), y::text), ''นิเทศห้องเรียน ห้อง '' || c.room_code,\n'
    || E'      to_char(c.at_date, ''YYYY-MM-DD'') || ''_'' || substr(p_path, 1, 8) || ''_'' || case when split_part(p_path, ''/'', 2) like ''fix-%'' then ''แก้ไข_'' else '''' end, true;';
  d2 text := pg_get_functiondef('private.drive_retry_list(integer)'::regprocedure);
begin
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'drive_sync_target anchor not found once'; end if;
  execute replace(d, a, ins || a);
  if position('''repair-files'')' in d2) = 0 then raise exception 'drive_retry_list anchor missing'; end if;
  execute replace(d2, '''repair-files'')', '''repair-files'',''sv-photos'')');
end $m$;
