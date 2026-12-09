-- THK-Academic จัดสอนแทน (9 Dec 2026). Spec: THK-Academic/docs/superpowers/specs/2026-12-09-substitute-teaching-design.md
-- Leaves of teachers → their classes (tt_slots of their confirmed timetable names) become items to cover; arrangers
-- (THK-Academic admins + ss_roles tick) assign substitutes. Availability and score are computed here, never trusted from the page.

create table public.ss_roles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  by_name text, at timestamptz not null default now());

create table public.ss_people (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  dept text check (dept is null or length(dept) between 1 and 40),
  by_name text, at timestamptz not null default now());

create table public.ss_leaves (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('sick', 'personal', 'duty', 'other')),
  from_date date not null, to_date date not null check (to_date >= from_date and to_date - from_date <= 31),
  note text check (length(note) <= 300),
  status text not null default 'active' check (status in ('active', 'cancelled')),
  by_user uuid, by_name text, at timestamptz not null default now());
create index ss_leaves_user on public.ss_leaves (user_id, from_date);

create table public.ss_subs (
  id uuid primary key default gen_random_uuid(),
  leave_id uuid not null references public.ss_leaves(id) on delete cascade,
  day date not null, period int not null, grade int not null, room int not null,
  subject text, place text,
  orig_user uuid not null references public.profiles(id) on delete cascade,
  sub_user uuid references public.profiles(id) on delete set null,
  status text not null default 'waiting' check (status in ('waiting', 'assigned', 'none', 'cancelled')),
  note text check (length(note) <= 200),
  by_name text, at timestamptz not null default now(),
  log jsonb not null default '[]',
  unique (leave_id, day, period, grade, room));
create index ss_subs_day on public.ss_subs (day, period);
create index ss_subs_sub on public.ss_subs (sub_user, day);
create index ss_subs_orig on public.ss_subs (orig_user);

alter table public.ss_roles enable row level security;
alter table public.ss_people enable row level security;
alter table public.ss_leaves enable row level security;
alter table public.ss_subs enable row level security;
revoke all on public.ss_roles, public.ss_people, public.ss_leaves, public.ss_subs from anon, authenticated;
grant select on public.ss_roles, public.ss_people, public.ss_leaves, public.ss_subs to authenticated;

create or replace function private.ss_arranger() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.acad_admin() or (private.is_staff() and exists (select 1 from public.ss_roles r where r.user_id = auth.uid())), false) $$;
revoke all on function private.ss_arranger() from public, anon;
grant execute on function private.ss_arranger() to authenticated;

create policy "staff read ss_roles" on public.ss_roles for select to authenticated using ((select private.is_staff()));
create policy "staff read ss_people" on public.ss_people for select to authenticated using ((select private.is_staff()));
create policy "arrangers or own leave" on public.ss_leaves for select to authenticated
  using ((select private.ss_arranger()) or user_id = (select auth.uid()));
create policy "staff read ss_subs" on public.ss_subs for select to authenticated using ((select private.is_staff()));
create policy "staff only" on public.ss_roles as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff only" on public.ss_people as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff only" on public.ss_leaves as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff only" on public.ss_subs as restrictive for select to authenticated using ((select private.is_staff()));

create trigger zz_readonly_guard before insert or update or delete on public.ss_roles for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.ss_people for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.ss_leaves for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.ss_subs for each statement execute function private.readonly_guard();

-- current timetable term = the newest one loaded
create or replace function private.ss_term(out y int, out t int)
language sql stable security definer set search_path = '' as $$
  select year, term from public.tt_periods order by year desc, term desc limit 1 $$;

create or replace function private.ss_today() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Bangkok')::date $$;

-- why a teacher cannot take period p of day d ('' = free). p_except = items being moved (assign / swap)
create or replace function private.ss_busy(p_user uuid, p_day date, p_period int, p_except uuid[] default '{}')
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select 'leave' from public.ss_leaves l where l.user_id = p_user and l.status = 'active' and p_day between l.from_date and l.to_date limit 1),
    (select 'class' from public.tt_slots s join public.tt_teachers n on n.year = s.year and n.term = s.term and n.name = s.teacher and n.confirmed and n.user_id = p_user
      cross join private.ss_term() c
      where s.year = c.y and s.term = c.t and s.kind = 'class' and s.day = extract(isodow from p_day)::int and s.period = p_period limit 1),
    (select 'sub' from public.ss_subs x where x.sub_user = p_user and x.day = p_day and x.period = p_period and x.status = 'assigned'
      and not (x.id = any (p_except)) limit 1),
    '') $$;

-- every teacher with a confirmed timetable name, ranked for one item (the sample app's formula)
create or replace function private.ss_rank(p_id uuid)
returns table(user_id uuid, name text, dept text, busy text, daily int, total int, same_dept boolean, score int)
language sql stable security definer set search_path = '' as $$
  with it as (select * from public.ss_subs where id = p_id),
  c as (select * from private.ss_term()),
  od as (select pp.dept from it join public.ss_people pp on pp.user_id = it.orig_user),
  ppl as (select distinct n.user_id from public.tt_teachers n, c where n.year = c.y and n.term = c.t and n.confirmed and n.user_id is not null),
  r as (
    select u.user_id, pr.name, sp.dept,
      private.ss_busy(u.user_id, it.day, it.period, array[it.id]) busy,
      (select count(*) from public.tt_slots s join public.tt_teachers n on n.year = s.year and n.term = s.term and n.name = s.teacher and n.confirmed and n.user_id = u.user_id
         where s.year = c.y and s.term = c.t and s.kind = 'class' and s.day = extract(isodow from it.day)::int)::int daily,
      (select count(*) from public.ss_subs x where x.sub_user = u.user_id and x.status = 'assigned')::int total,
      coalesce(sp.dept is not null and sp.dept = (select dept from od), false) same_dept
    from ppl u cross join it cross join c
    join public.profiles pr on pr.id = u.user_id and pr.role not in ('pending', 'parent', 'security')
    left join public.ss_people sp on sp.user_id = u.user_id
    where u.user_id <> it.orig_user)
  select r.*, least(100, case when r.busy = '' then 60 + greatest(0, 20 - r.daily * 4) + case when r.same_dept then 10 else 0 end + greatest(0, 10 - r.total * 2) else 10 end)::int
  from r order by (r.busy = '') desc, 8 desc, r.daily, r.total, r.name $$;

create or replace function private.ss_need_arranger() returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.ss_arranger() then raise exception 'เฉพาะผู้จัดสอนแทน / ผู้ดูแล THK-Academic' using errcode = '42501'; end if;
end $$;

create or replace function private.ss_me() returns text language sql stable security definer set search_path = '' as $$
  select coalesce(name, email) from public.profiles where id = auth.uid() $$;

-- record / edit a leave; (re)creates the items of its days from the timetable, cancels items outside the new range
create or replace function public.ss_leave_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid; v_user uuid := (p ->> 'user_id')::uuid;
  v_from date := (p ->> 'from_date')::date; v_to date := (p ->> 'to_date')::date;
  v_kind text := p ->> 'kind'; v_note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
  v_today date := private.ss_today(); c record; v_old record; v_me text := private.ss_me(); n int; gone uuid[];
begin
  perform private.ss_need_arranger();
  select * into c from private.ss_term();
  if c.y is null then raise exception 'ยังไม่มีตารางสอนในระบบ' using errcode = 'P0002'; end if;
  if v_kind is null or v_kind not in ('sick', 'personal', 'duty', 'other') then raise exception 'เลือกประเภทการลา' using errcode = '22023'; end if;
  if v_from is null or v_to is null or v_to < v_from then raise exception 'ช่วงวันที่ไม่ถูกต้อง' using errcode = '22023'; end if;
  if v_from < v_today - 7 or v_to > v_today + 60 or v_to - v_from > 31 then raise exception 'บันทึกได้ตั้งแต่ 7 วันก่อนถึง 60 วันข้างหน้า ครั้งละไม่เกิน 31 วัน' using errcode = '22023'; end if;
  if length(coalesce(v_note, '')) > 300 then raise exception 'เหตุผลยาวเกิน 300 ตัวอักษร' using errcode = '22023'; end if;
  if v_id is not null then
    select * into v_old from public.ss_leaves where id = v_id for update;
    if not found or v_old.status <> 'active' then raise exception 'ไม่พบการลานี้ หรือถูกยกเลิกแล้ว' using errcode = 'P0002'; end if;
    v_user := v_old.user_id;
  end if;
  if v_user is null or not exists (select 1 from public.tt_teachers n where n.year = c.y and n.term = c.t and n.confirmed and n.user_id = v_user) then
    raise exception 'ครูคนนี้ยังไม่ได้จับคู่ชื่อในตารางสอน (ตารางสอน → จับคู่ชื่อครู)' using errcode = '22023';
  end if;
  if exists (select 1 from public.ss_leaves l where l.user_id = v_user and l.status = 'active' and l.id is distinct from v_id
             and l.from_date <= v_to and l.to_date >= v_from) then
    raise exception 'ครูคนนี้มีการลาที่ซ้อนกับช่วงวันนี้อยู่แล้ว' using errcode = '23505';
  end if;
  if v_id is null then
    insert into public.ss_leaves (user_id, kind, from_date, to_date, note, by_user, by_name)
    values (v_user, v_kind, v_from, v_to, v_note, auth.uid(), v_me) returning id into v_id;
  else
    update public.ss_leaves set kind = v_kind, from_date = v_from, to_date = v_to, note = v_note where id = v_id;
    with x as (update public.ss_subs set status = 'cancelled', at = now(),
                 log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'cancel', 'by', v_me, 'from', sub_user))
               where leave_id = v_id and status <> 'cancelled' and (day < v_from or day > v_to) returning sub_user, status)
    select array_agg(distinct sub_user) filter (where sub_user is not null) into gone from x;
    update public.ss_subs set sub_user = null where leave_id = v_id and status = 'cancelled' and (day < v_from or day > v_to);
    if gone is not null then
      perform private.push_notify(gone, 'จัดสอนแทน: ยกเลิกคาบสอนแทน', 'มีคาบสอนแทนของคุณถูกยกเลิก · แตะเพื่อดู', '#/sub/mine', 'sub-removed');
    end if;
  end if;
  insert into public.ss_subs (leave_id, day, period, grade, room, subject, place, orig_user, by_name)
  select v_id, d::date, s.period, s.grade, s.room, s.subject, s.place, v_user, v_me
    from generate_series(v_from, v_to, interval '1 day') d
    join public.tt_slots s on s.year = c.y and s.term = c.t and s.kind = 'class' and s.day = extract(isodow from d)::int
    join public.tt_teachers n on n.year = s.year and n.term = s.term and n.name = s.teacher and n.confirmed and n.user_id = v_user
   where extract(isodow from d) between 1 and 5
  on conflict (leave_id, day, period, grade, room) do update set status = 'waiting', at = now()
    where public.ss_subs.status = 'cancelled';
  select count(*) into n from public.ss_subs where leave_id = v_id and status <> 'cancelled';
  return jsonb_build_object('id', v_id, 'items', n);
end $$;

create or replace function public.ss_leave_cancel(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me text := private.ss_me(); gone uuid[];
begin
  perform private.ss_need_arranger();
  update public.ss_leaves set status = 'cancelled' where id = p_id and status = 'active';
  if not found then raise exception 'ไม่พบการลานี้ หรือถูกยกเลิกแล้ว' using errcode = 'P0002'; end if;
  with x as (update public.ss_subs set status = 'cancelled', at = now(),
               log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'cancel', 'by', v_me, 'from', sub_user))
             where leave_id = p_id and status <> 'cancelled' returning sub_user)
  select array_agg(distinct sub_user) filter (where sub_user is not null) into gone from x;
  update public.ss_subs set sub_user = null where leave_id = p_id;
  if gone is not null then
    perform private.push_notify(gone, 'จัดสอนแทน: ยกเลิกคาบสอนแทน', 'มีคาบสอนแทนของคุณถูกยกเลิก · แตะเพื่อดู', '#/sub/mine', 'sub-removed');
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.ss_leave_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.ss_need_arranger();
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'user_id', l.user_id, 'name', coalesce(p.name, p.email), 'kind', l.kind,
      'from_date', l.from_date, 'to_date', l.to_date, 'note', l.note, 'status', l.status, 'by_name', l.by_name, 'at', l.at,
      'waiting', (select count(*) from public.ss_subs s where s.leave_id = l.id and s.status = 'waiting'),
      'items', (select count(*) from public.ss_subs s where s.leave_id = l.id and s.status <> 'cancelled')) order by l.from_date desc, l.at desc)
    from public.ss_leaves l join public.profiles p on p.id = l.user_id where l.to_date >= private.ss_today() - 120), '[]');
end $$;

create or replace function public.ss_candidates(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.ss_need_arranger();
  if not exists (select 1 from public.ss_subs where id = p_id) then raise exception 'ไม่พบรายการ' using errcode = 'P0002'; end if;
  return coalesce((select jsonb_agg(to_jsonb(r)) from private.ss_rank(p_id) r), '[]');
end $$;

-- p_user = substitute; null + p_none = no substitute (reason); both null = back to waiting
create or replace function public.ss_assign(p_id uuid, p_user uuid, p_none text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare x record; v_me text := private.ss_me(); v_busy text; v_none text := nullif(btrim(coalesce(p_none, '')), '');
begin
  perform private.ss_need_arranger();
  select s.* into x from public.ss_subs s join public.ss_leaves l on l.id = s.leave_id where s.id = p_id and l.status = 'active' for update of s;
  if not found or x.status = 'cancelled' then raise exception 'ไม่พบรายการ หรือถูกยกเลิกแล้ว' using errcode = 'P0002'; end if;
  if p_user is not null then
    if p_user = x.orig_user then raise exception 'เลือกครูที่ลาเป็นครูแทนไม่ได้' using errcode = '22023'; end if;
    if not exists (select 1 from public.profiles p where p.id = p_user and p.role not in ('pending', 'parent', 'security')) then
      raise exception 'ไม่พบบัญชีครูนี้' using errcode = '22023'; end if;
    v_busy := private.ss_busy(p_user, x.day, x.period, array[x.id]);
    if v_busy <> '' then raise exception '%', case v_busy when 'leave' then 'ครูคนนี้ลา / ไปราชการวันนั้น' when 'class' then 'ครูคนนี้ติดสอนตามตารางคาบนี้'
      else 'ครูคนนี้ติดสอนแทนรายการอื่นคาบนี้' end using errcode = '23P01'; end if;
    update public.ss_subs set sub_user = p_user, status = 'assigned', note = null, by_name = v_me, at = now(),
      log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'assign', 'by', v_me, 'to', p_user, 'from', x.sub_user)) where id = p_id;
    if p_user is distinct from x.sub_user then
      perform private.push_notify(array[p_user], 'จัดสอนแทน: คุณมีคาบสอนแทน',
        to_char(x.day, 'DD/MM') || ' คาบ ' || x.period || ' ม.' || x.grade || '/' || x.room || coalesce(' ' || x.subject, ''), '#/sub/mine', 'sub-assigned');
    end if;
  elsif v_none is not null then
    if length(v_none) < 3 or length(v_none) > 200 then raise exception 'ระบุเหตุผล 3–200 ตัวอักษร' using errcode = '22023'; end if;
    update public.ss_subs set sub_user = null, status = 'none', note = v_none, by_name = v_me, at = now(),
      log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'none', 'by', v_me, 'note', v_none, 'from', x.sub_user)) where id = p_id;
  else
    update public.ss_subs set sub_user = null, status = 'waiting', note = null, by_name = v_me, at = now(),
      log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'reset', 'by', v_me, 'from', x.sub_user)) where id = p_id;
  end if;
  if x.sub_user is not null and x.sub_user is distinct from p_user then
    perform private.push_notify(array[x.sub_user], 'จัดสอนแทน: ยกเลิกคาบสอนแทน',
      to_char(x.day, 'DD/MM') || ' คาบ ' || x.period || ' ม.' || x.grade || '/' || x.room, '#/sub/mine', 'sub-removed');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- every waiting item of a day → the best free teacher (one by one, so a teacher never gets two items of one period)
create or replace function public.ss_auto(p_day date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare it record; best uuid; ok int := 0; miss int := 0; v_me text := private.ss_me(); u uuid; k int;
begin
  perform private.ss_need_arranger();
  for it in select s.* from public.ss_subs s join public.ss_leaves l on l.id = s.leave_id
             where s.day = p_day and s.status = 'waiting' and l.status = 'active' order by s.period, s.grade, s.room for update of s loop
    select r.user_id into best from private.ss_rank(it.id) r where r.busy = '' limit 1;
    if best is null then miss := miss + 1; continue; end if;
    update public.ss_subs set sub_user = best, status = 'assigned', by_name = v_me, at = now(),
      log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'auto', 'by', v_me, 'to', best)) where id = it.id;
    ok := ok + 1;
  end loop;
  for u, k in select s.sub_user, count(*) from public.ss_subs s
               where s.day = p_day and s.status = 'assigned' and s.log -> -1 ->> 'action' = 'auto' and (s.log -> -1 ->> 'at')::timestamptz >= now()
               group by s.sub_user loop
    perform private.push_notify(array[u], 'จัดสอนแทน: คุณมีคาบสอนแทน', to_char(p_day, 'DD/MM') || ' จำนวน ' || k || ' คาบ · แตะเพื่อดู', '#/sub/mine', 'sub-assigned');
  end loop;
  return jsonb_build_object('assigned', ok, 'missing', miss);
end $$;

create or replace function public.ss_swap(p_a uuid, p_b uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a record; b record; v_me text := private.ss_me(); v text;
begin
  perform private.ss_need_arranger();
  select * into a from public.ss_subs where id = p_a for update;
  select * into b from public.ss_subs where id = p_b for update;
  if a.id is null or b.id is null or a.id = b.id or a.status <> 'assigned' or b.status <> 'assigned' or a.day <> b.day then
    raise exception 'สลับได้เฉพาะ 2 รายการที่จัดครูแทนแล้วในวันเดียวกัน' using errcode = '22023'; end if;
  if a.sub_user = b.sub_user then raise exception 'สองรายการนี้เป็นครูแทนคนเดียวกัน' using errcode = '22023'; end if;
  if b.sub_user = a.orig_user or a.sub_user = b.orig_user then raise exception 'ครูที่ลาสอนแทนตัวเองไม่ได้' using errcode = '22023'; end if;
  v := private.ss_busy(b.sub_user, a.day, a.period, array[a.id, b.id]);
  if v = '' then v := private.ss_busy(a.sub_user, b.day, b.period, array[a.id, b.id]); end if;
  if v <> '' then raise exception 'สลับไม่ได้: ครูคนใดคนหนึ่งไม่ว่างในคาบใหม่' using errcode = '23P01'; end if;
  update public.ss_subs set sub_user = b.sub_user, by_name = v_me, at = now(),
    log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'swap', 'by', v_me, 'to', b.sub_user, 'from', a.sub_user)) where id = a.id;
  update public.ss_subs set sub_user = a.sub_user, by_name = v_me, at = now(),
    log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'swap', 'by', v_me, 'to', a.sub_user, 'from', b.sub_user)) where id = b.id;
  perform private.push_notify(array[a.sub_user, b.sub_user], 'จัดสอนแทน: คาบสอนแทนของคุณเปลี่ยน', to_char(a.day, 'DD/MM') || ' · แตะเพื่อดู', '#/sub/mine', 'sub-assigned');
  return jsonb_build_object('ok', true);
end $$;

-- day table / reports / my items: every staff member (no leave type or reason)
create or replace function public.ss_list(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 200 then raise exception 'ช่วงวันที่ไม่ถูกต้อง (ไม่เกิน 200 วัน)' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'leave_id', s.leave_id, 'day', s.day, 'period', s.period, 'grade', s.grade, 'room', s.room,
      'subject', s.subject, 'place', s.place, 'orig_user', s.orig_user, 'orig_name', coalesce(o.name, o.email), 'sub_user', s.sub_user,
      'sub_name', coalesce(t.name, t.email), 'status', s.status, 'note', s.note, 'by_name', s.by_name, 'at', s.at) order by s.day, s.period, s.grade, s.room)
    from public.ss_subs s join public.profiles o on o.id = s.orig_user left join public.profiles t on t.id = s.sub_user
    where s.day between p_from and p_to and s.status <> 'cancelled'), '[]');
end $$;

-- settings: teachers with a confirmed timetable name, their subject group and arranger tick
create or replace function public.ss_people() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.ss_need_arranger();
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(p.name, p.email), 'dept', sp.dept,
      'arranger', exists (select 1 from public.ss_roles r where r.user_id = p.id), 'acad', (p.app_access ->> 'acad_admin') = 'true') order by coalesce(p.name, p.email))
    from public.profiles p left join public.ss_people sp on sp.user_id = p.id
    where p.role not in ('pending', 'parent', 'security')
      and (exists (select 1 from public.tt_teachers n, private.ss_term() c where n.year = c.y and n.term = c.t and n.confirmed and n.user_id = p.id)
           or exists (select 1 from public.ss_roles r where r.user_id = p.id))), '[]');
end $$;

create or replace function public.ss_role_set(p_user uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me text := private.ss_me(); v_name text;
begin
  if auth.uid() is null or not private.acad_admin() then raise exception 'เฉพาะผู้ดูแล THK-Academic' using errcode = '42501'; end if;
  select coalesce(name, email) into v_name from public.profiles where id = p_user and role not in ('pending', 'parent', 'security');
  if v_name is null then raise exception 'ไม่พบบัญชีครูนี้' using errcode = '22023'; end if;
  if p_on then insert into public.ss_roles (user_id, by_name) values (p_user, v_me) on conflict do nothing;
  else delete from public.ss_roles where user_id = p_user; end if;
  insert into public.registry_history (student_id, action, detail)
  values (null, 'สิทธิ์ผู้จัดสอนแทน', case when p_on then 'ให้สิทธิ์ ' else 'เอาสิทธิ์ออก ' end || v_name || ' (THK-Academic)');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.ss_dept_set(p_user uuid, p_dept text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v text := nullif(btrim(coalesce(p_dept, '')), '');
begin
  perform private.ss_need_arranger();
  if length(coalesce(v, '')) > 40 then raise exception 'ชื่อกลุ่มสาระยาวเกิน' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'ไม่พบบัญชีครูนี้' using errcode = '22023'; end if;
  insert into public.ss_people (user_id, dept, by_name) values (p_user, v, private.ss_me())
  on conflict (user_id) do update set dept = excluded.dept, by_name = excluded.by_name, at = now();
  return jsonb_build_object('ok', true);
end $$;

do $$ declare f text; begin
  foreach f in array array['private.ss_term()', 'private.ss_today()', 'private.ss_busy(uuid, date, int, uuid[])', 'private.ss_rank(uuid)',
    'private.ss_need_arranger()', 'private.ss_me()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.ss_leave_save(jsonb)', 'public.ss_leave_cancel(uuid)', 'public.ss_leave_list()', 'public.ss_candidates(uuid)',
    'public.ss_assign(uuid, uuid, text)', 'public.ss_auto(date)', 'public.ss_swap(uuid, uuid)', 'public.ss_list(date, date)', 'public.ss_people()',
    'public.ss_role_set(uuid, boolean)', 'public.ss_dept_set(uuid, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- push: #/sub… notices open THK-Academic (same routing as #/sv)
create or replace function private.push_notify(p_users uuid[], p_title text, p_body text, p_url text, p_tag text)
returns integer language plpgsql security definer set search_path = '' as $$
declare n int; v_acad boolean := coalesce(p_url, '') ~ '^#/(sv|tt|sub|admins|academic)([/?]|$)';
begin
  insert into public.notices (user_id, title, body, url, tag)
  select p.id, left(p_title, 120), left(coalesce(p_body, ''), 400), coalesce(p_url, '#/'), coalesce(p_tag, '')
    from public.profiles p where p.id = any (p_users);
  insert into private.push_queue (user_id, title, body, url, tag, app)
  select u.uid, p_title, p_body, p_url, p_tag, a.app
    from (select distinct s.user_id uid from public.push_subs s where s.user_id = any (p_users)) u
    cross join lateral (select case when v_acad and exists (select 1 from public.push_subs x where x.user_id = u.uid and x.app = 'academic')
                                    then 'academic' else 'life' end app) a
   where exists (select 1 from public.push_subs y where y.user_id = u.uid and y.app = a.app);
  get diagnostics n = row_count;
  if n > 0 then perform private.push_kick(); end if;
  return n;
end $$;
