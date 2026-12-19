-- จัดสอนแทน: แลกคาบ / สอนแทน แยกกฎ, เลือกครูเอง, ข้อยกเว้นต่างกลุ่มสาระ, สถานที่, ห้ามอนุมัติคำขอตัวเอง
-- spec: docs/superpowers/specs/2026-12-19-exchange-substitute-dual-role-design.md (owner approved C1–C10, 19 Dec 2026)
-- rollback: 20261219030000_ss_exchange_rules_rollback.sql (restores the functions saved below)

-- 0. backup of data and of every function this migration replaces
create table if not exists private.ss_bak_20261219_leaves as select * from public.ss_leaves;
create table if not exists private.ss_bak_20261219_subs as select * from public.ss_subs;
create table if not exists private.ss_bak_20261219_signs as select * from public.ss_signs;
alter table private.ss_bak_20261219_leaves enable row level security;
alter table private.ss_bak_20261219_subs enable row level security;
alter table private.ss_bak_20261219_signs enable row level security;
create table if not exists private.ss_fn_bak_20261219 as
  select p.oid::regprocedure::text sig, pg_get_functiondef(p.oid) def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where (n.nspname, p.proname) in (('public','ss_choose'),('public','ss_auto'),('public','ss_publish'),('public','ss_sign'),('public','ss_form'),
    ('public','ss_list'),('public','ss_choices'),('private','ss_sign_turn'),('private','ss_heads_of'),('private','ss_rank2'),('private','ss_swap_options'),('private','ss_reasons'));
alter table private.ss_fn_bak_20261219 enable row level security;

-- 1. places (admin sets how many classes a place takes at once; no row = 1)
create table public.ss_places (
  place text primary key check (length(place) between 1 and 60),
  capacity int not null default 1 check (capacity between 1 and 50),
  note text check (note is null or length(note) <= 200),
  by_user uuid, by_name text, updated_at timestamptz not null default now());
alter table public.ss_places enable row level security;
create policy "staff read ss_places" on public.ss_places for select to authenticated using ((select private.is_staff()));
create policy "staff only" on public.ss_places as restrictive for select to authenticated using ((select private.is_staff()));
revoke all on public.ss_places from anon, authenticated;
grant select on public.ss_places to authenticated;
create trigger zz_readonly_guard before insert or update or delete on public.ss_places for each statement execute function private.readonly_guard();

create function public.ss_place_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_place text := btrim(coalesce(p ->> 'place', '')); v_cap int := nullif(p ->> 'capacity', '')::int;
  v_note text := nullif(btrim(coalesce(p ->> 'note', '')), ''); v_me text := private.ss_me();
begin
  if not coalesce(private.acad_admin(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if length(v_place) not between 1 and 60 then raise exception 'ระบุสถานที่' using errcode = '22023'; end if;
  if v_cap is null or v_cap not between 1 and 50 then raise exception 'จำนวนห้องเรียนพร้อมกัน 1–50' using errcode = '22023'; end if;
  if length(coalesce(v_note, '')) > 200 then raise exception 'หมายเหตุไม่เกิน 200 ตัวอักษร' using errcode = '22023'; end if;
  insert into public.ss_places (place, capacity, note, by_user, by_name, updated_at) values (v_place, v_cap, v_note, auth.uid(), v_me, now())
  on conflict (place) do update set capacity = excluded.capacity, note = excluded.note, by_user = excluded.by_user, by_name = excluded.by_name, updated_at = now();
  perform private.acad_log('sub', 'ตั้งค่าสถานที่', v_place || ' · ' || v_cap || ' ห้องเรียนพร้อมกัน', null);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.ss_place_save(jsonb) from public, anon;
grant execute on function public.ss_place_save(jsonb) to authenticated;

-- classes (other than the given one) using a place at a date + period, against its capacity
-- shortcut: classes moved AWAY from that place by other swaps are not subtracted (may refuse a rare valid swap); upgrade if it bites
create function private.ss_place_err(p_place text, p_day date, p_period int, p_grade int, p_room int, p_except uuid[]) returns text
language sql stable security definer set search_path = '' as $$
  with c as (select * from private.ss_term()),
  n as (
    select count(*) k from public.tt_slots s, c where s.year = c.y and s.term = c.t and s.kind = 'class' and s.place = p_place
      and s.day = extract(isodow from p_day)::int and s.period = p_period and (s.grade, s.room) <> (p_grade, p_room)
    union all
    select count(*) from public.ss_subs y, c where y.kind = 'swap' and y.status = 'assigned' and not (y.id = any (p_except))
      and y.day = p_day and y.period = p_period and (y.grade, y.room) <> (p_grade, p_room)
      and exists (select 1 from public.tt_slots sl where sl.year = c.y and sl.term = c.t and sl.kind = 'class' and sl.grade = y.swap_grade and sl.room = y.swap_room
        and sl.day = extract(isodow from y.swap_day)::int and sl.period = y.swap_period and sl.place = p_place)
    union all
    select count(*) from public.ss_subs y where y.kind = 'swap' and y.status = 'assigned' and not (y.id = any (p_except))
      and y.swap_day = p_day and y.swap_period = p_period and y.place = p_place and (y.grade, y.room) <> (p_grade, p_room))
  select case when coalesce(btrim(p_place), '') = '' then ''
    when (select sum(k) from n) >= coalesce((select capacity from public.ss_places where place = p_place), 1)
      then 'สถานที่ ' || p_place || ' มีห้องเรียนอื่นใช้อยู่ในวัน / คาบนั้น'
    else '' end $$;
revoke all on function private.ss_place_err(text, date, int, int, int, uuid[]) from public, anon, authenticated;

-- 2. exceptions (reason kept apart: ss_subs is readable by every staff member)
alter table public.ss_subs add column if not exists exception boolean not null default false;
create table private.ss_exceptions (
  item_id uuid primary key references public.ss_subs (id) on delete cascade,
  reason text not null check (reason in ('coord', 'busy', 'pref', 'arranged', 'teach', 'other')),
  note text check (note is null or length(note) <= 200),
  by_user uuid, at timestamptz not null default now());
alter table private.ss_exceptions enable row level security;
revoke all on private.ss_exceptions from public, anon, authenticated;

create function private.ss_exc_label(p text) returns text language sql immutable set search_path = '' as $$
  select case p when 'coord' then 'ไม่สามารถประสานงานภายในกลุ่มสาระได้' when 'busy' then 'ครูภายในกลุ่มสาระไม่สะดวกรับคาบ'
    when 'pref' then 'ไม่สะดวกประสานงานภายในกลุ่มสาระ' when 'arranged' then 'ได้ประสานงานกับครูต่างกลุ่มสาระไว้แล้ว'
    when 'teach' then 'ความเหมาะสมในการจัดการเรียนการสอน' when 'other' then 'อื่น ๆ' end $$;

-- 3. ranking: + subs_month (display only; ordering keeps the term count)
drop function if exists private.ss_rank2(uuid) cascade;
create function private.ss_rank2(p_id uuid)
 returns table(user_id uuid, name text, dept text, same_dept boolean, busy text, periods_today integer, run_if integer, subs_term integer, has_tt boolean, duty text, subs_month integer)
 language sql stable security definer set search_path = '' as $function$
  with it as (select * from public.ss_subs where id = p_id),
  c as (select * from private.ss_term()),
  ts as (select private.ss_term_start() d),
  mo as (select date_trunc('month', (now() at time zone 'Asia/Bangkok'))::date d),
  mx as (select max_run from public.ss_settings where id = 1),
  od as (select pp.dept from it join public.ss_people pp on pp.user_id = it.orig_user),
  ttn as (select n.user_id, n.name from public.tt_teachers n, c where n.year = c.y and n.term = c.t and n.confirmed and n.user_id is not null),
  ttp as (select distinct user_id from ttn),
  ppl as (select user_id from ttp union select sp.user_id from public.ss_people sp where sp.dept is not null),
  moved as (select x.sub_user u, x.swap_period p, x.swap_grade g, x.swap_room rm from public.ss_subs x, it
            where x.kind = 'swap' and x.status = 'assigned' and x.swap_day = it.day and x.id <> it.id),
  cls as (select ttn.user_id u, s.period p from public.tt_slots s cross join c cross join it join ttn on ttn.name = s.teacher
          where s.year = c.y and s.term = c.t and s.kind = 'class' and s.day = extract(isodow from it.day)::int
            and not exists (select 1 from moved m where m.u = ttn.user_id and m.p = s.period and m.g = s.grade and m.rm = s.room)),
  sb as (select x.sub_user u, x.period p from public.ss_subs x, it where x.day = it.day and x.status = 'assigned' and x.sub_user is not null and x.id <> it.id),
  sw as (select x.orig_user u, x.swap_period p from public.ss_subs x, it where x.kind = 'swap' and x.status = 'assigned' and x.swap_day = it.day and x.id <> it.id),
  lv as (select distinct l.user_id u from public.ss_leaves l, it where l.status = 'active' and it.day between l.from_date and l.to_date),
  allp as (select u, array_agg(distinct p order by p) ps from (select u, p from cls union select u, p from sb union select u, p from sw) z group by u),
  cnt as (select x.sub_user u, count(*)::int k from public.ss_subs x, it, ts where x.status = 'assigned' and x.sub_user is not null and x.id <> it.id
            and x.day >= ts.d group by x.sub_user),
  cm as (select x.sub_user u, count(*)::int k from public.ss_subs x, it, mo where x.status = 'assigned' and x.sub_user is not null and x.id <> it.id
            and x.day >= mo.d and x.day < (mo.d + interval '1 month') group by x.sub_user),
  dut as (select ttn.user_id u, string_agg(distinct d.label, ', ') lb from public.tt_duties d cross join c cross join it join ttn on ttn.name = d.teacher
          where d.year = c.y and d.term = c.t and d.day = extract(isodow from it.day)::int and d.period = it.period group by ttn.user_id),
  r as (
    select u.user_id, coalesce(pr.name, pr.email) name, sp.dept,
      coalesce(sp.dept is not null and sp.dept = (select dept from od), false) same_dept,
      case when exists (select 1 from lv where lv.u = u.user_id) then 'leave'
           when exists (select 1 from cls where cls.u = u.user_id and cls.p = it.period) then 'class'
           when exists (select 1 from sb where sb.u = u.user_id and sb.p = it.period) then 'sub'
           when exists (select 1 from sw where sw.u = u.user_id and sw.p = it.period) then 'swap'
           else '' end busy,
      coalesce(a.ps, '{}') dp, it.period ip, coalesce(cn.k, 0) subs_term, coalesce(cmm.k, 0) subs_month,
      exists (select 1 from ttp where ttp.user_id = u.user_id) has_tt, dut.lb duty
    from ppl u cross join it
    join public.profiles pr on pr.id = u.user_id and pr.role not in ('pending', 'intern', 'parent', 'security')
    left join public.ss_people sp on sp.user_id = u.user_id
    left join allp a on a.u = u.user_id
    left join cnt cn on cn.u = u.user_id
    left join cm cmm on cmm.u = u.user_id
    left join dut on dut.u = u.user_id
    where u.user_id <> it.orig_user)
  select r.user_id, r.name, r.dept, r.same_dept, r.busy, cardinality(r.dp), private.ss_run(r.dp || r.ip), r.subs_term, r.has_tt, r.duty, r.subs_month
  from r
  order by (r.busy = '') desc, r.same_dept desc, (private.ss_run(r.dp || r.ip) > (select max_run from mx)) asc,
    cardinality(r.dp), private.ss_run(r.dp || r.ip), r.subs_term, r.name $function$;
revoke all on function private.ss_rank2(uuid) from public, anon, authenticated;

-- 4. swap partners: + same_dept (listed first), + place, both moves must fit their place
drop function if exists private.ss_swap_options(uuid) cascade;
create function private.ss_swap_options(p_id uuid)
 returns table(user_id uuid, name text, dept text, subject text, swap_day date, swap_period integer, grade integer, room integer, starts text, ends text, same_dept boolean, place text)
 language sql stable security definer set search_path = '' as $function$
  with it as (select x.*, l.from_date, l.to_date from public.ss_subs x join public.ss_leaves l on l.id = x.leave_id where x.id = p_id),
  c as (select * from private.ss_term()),
  od as (select pp.dept from it join public.ss_people pp on pp.user_id = it.orig_user),
  wk as (select (it.day - (extract(isodow from it.day)::int - 1))::date w from it),
  o as (
    select distinct n.user_id, s.subject, (wk.w + s.day - 1 + 7 * g.g) d2, s.period p2, s.grade, s.room, s.place
    from it cross join c cross join wk cross join generate_series(0, 1) g(g)
    join public.tt_slots s on s.year = c.y and s.term = c.t and s.kind = 'class' and s.grade = it.grade and s.room = it.room and s.day between 1 and 5
    join public.tt_teachers n on n.year = s.year and n.term = s.term and n.name = s.teacher and n.confirmed and n.user_id is not null and n.user_id <> it.orig_user
    where (wk.w + s.day - 1 + 7 * g.g) >= (now() at time zone 'Asia/Bangkok')::date
      and (wk.w + s.day - 1 + 7 * g.g) not between it.from_date and it.to_date)
  select o.user_id, coalesce(pr.name, pr.email), sp.dept, o.subject, o.d2, o.p2, o.grade, o.room, to_char(tp.starts, 'HH24:MI'), to_char(tp.ends, 'HH24:MI'),
    coalesce(sp.dept is not null and sp.dept = (select dept from od), false), o.place
  from o cross join it cross join c
  join public.profiles pr on pr.id = o.user_id and pr.role not in ('pending', 'intern', 'parent', 'security')
  left join public.ss_people sp on sp.user_id = o.user_id
  left join public.tt_periods tp on tp.year = c.y and tp.term = c.t and tp.period = o.p2
  where private.ss_busy(o.user_id, it.day, it.period, array[it.id]) = ''
    and private.ss_busy(it.orig_user, o.d2, o.p2, array[it.id]) = ''
    and not exists (select 1 from public.ss_leaves l where l.user_id = o.user_id and l.status = 'active' and o.d2 between l.from_date and l.to_date)
    and not exists (select 1 from public.ss_subs x where x.kind = 'swap' and x.status = 'assigned' and x.id <> it.id
      and x.sub_user = o.user_id and x.swap_day = o.d2 and x.swap_period = o.p2)
    and private.ss_place_err(o.place, it.day, it.period, it.grade, it.room, array[it.id]) = ''
    and private.ss_place_err(it.place, o.d2, o.p2, it.grade, it.room, array[it.id]) = ''
  order by 11 desc, o.d2, o.p2, 2 $function$;
revoke all on function private.ss_swap_options(uuid) from public, anon, authenticated;

-- ss_reasons was dropped by the cascade above when it depended on the old signatures; recreate it unchanged
create or replace function private.ss_reasons(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $function$
  with k as (select * from private.ss_rank2(p_id)),
  it as (select * from public.ss_subs where id = p_id), c as (select * from private.ss_term())
  select jsonb_build_object(
    'same', jsonb_build_object('total', count(*) filter (where k.same_dept),
      'free', count(*) filter (where k.same_dept and k.busy = ''),
      'class', count(*) filter (where k.same_dept and k.busy = 'class'), 'leave', count(*) filter (where k.same_dept and k.busy = 'leave'),
      'sub', count(*) filter (where k.same_dept and k.busy = 'sub'), 'swap', count(*) filter (where k.same_dept and k.busy = 'swap')),
    'other', jsonb_build_object('total', count(*) filter (where not k.same_dept), 'free', count(*) filter (where not k.same_dept and k.busy = '')),
    'swap', jsonb_build_object(
      'teachers', (select count(distinct n.user_id) from it cross join c join public.tt_slots s on s.year = c.y and s.term = c.t and s.kind = 'class' and s.grade = it.grade and s.room = it.room
         join public.tt_teachers n on n.year = s.year and n.term = s.term and n.name = s.teacher and n.confirmed and n.user_id is not null and n.user_id <> it.orig_user),
      'options', (select count(*) from private.ss_swap_options(p_id))))
  from k $function$;
revoke all on function private.ss_reasons(uuid) from public, anon, authenticated;

-- 5. group priority gate (types 2 and 3); type 1 stays in ss_fit_err (same group only)
create function private.ss_gate(p_id uuid, p_kind text, p_user uuid, p_exc boolean) returns text
language plpgsql stable security definer set search_path = '' as $$
declare w text[]; o uuid; od text; ud text;
begin
  if p_kind is null or p_kind not in ('sub', 'swap') or p_user is null then return ''; end if;
  select coalesce(l.ways, '{}'), s.orig_user into w, o from public.ss_subs s join public.ss_leaves l on l.id = s.leave_id where s.id = p_id;
  if not (w && array['sub', 'swap', 'worksheet']) then return ''; end if;          -- old-flow leave: no group rule (C8)
  if p_kind = 'sub' and not ('worksheet' = any (w)) then return ''; end if;         -- type 1: ss_fit_err (same group only)
  select dept into od from public.ss_people where user_id = o;
  select dept into ud from public.ss_people where user_id = p_user;
  if od is not null and od = ud then return ''; end if;
  if p_exc then return ''; end if;
  if p_kind = 'sub' and exists (select 1 from private.ss_rank2(p_id) k where k.same_dept and k.busy = '') then
    return 'ยังมีครูกลุ่มสาระเดียวกันที่ว่างคาบนี้ เลือกครูในกลุ่มก่อน หรือกด "ขอเลือกครูต่างกลุ่มสาระ"'; end if;
  if p_kind = 'swap' and exists (select 1 from private.ss_swap_options(p_id) so where so.same_dept) then
    return 'ยังมีคู่แลกกลุ่มสาระเดียวกัน เลือกครูในกลุ่มก่อน หรือกด "ขอเลือกครูต่างกลุ่มสาระ"'; end if;
  return '';
end $$;
revoke all on function private.ss_gate(uuid, text, uuid, boolean) from public, anon, authenticated;

-- 6. choose: exception, group gate, actor in the log
create or replace function public.ss_choose(p_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $function$
declare x public.ss_subs; v_me text := private.ss_me(); v_kind text := nullif(p ->> 'kind', ''); v_user uuid := nullif(p ->> 'user', '')::uuid;
  v_busy text; o record; v_note text := nullif(btrim(coalesce(p ->> 'note', '')), ''); v_flow text; v_err text; v_ways text[]; v_owner uuid;
  v_d2 date := nullif(p ->> 'swap_day', '')::date; v_p2 int := nullif(p ->> 'swap_period', '')::int;
  v_exc jsonb := case when jsonb_typeof(p -> 'exception') = 'object' then p -> 'exception' end;
  v_reason text; v_exc_note text; v_flag boolean := false; od text; ud text;
begin
  perform private.ss_need_item(p_id);
  x := private.ss_item_for_edit(p_id);
  select l.ways, l.user_id, l.flow into v_ways, v_owner, v_flow from public.ss_leaves l where l.id = x.leave_id;
  if v_kind is not null and v_kind not in ('sub', 'swap', 'none') then raise exception 'ประเภทไม่ถูกต้อง' using errcode = '22023'; end if;
  if v_kind in ('sub', 'swap') and v_user is not null then
    select dept into od from public.ss_people where user_id = x.orig_user;
    select dept into ud from public.ss_people where user_id = v_user;
    v_flag := v_exc is not null and not (od is not null and od = ud);
  end if;
  if v_flag then
    if v_kind = 'sub' and not ('worksheet' = any (coalesce(v_ways, '{}'))) then
      raise exception 'สอนแทนอย่างเดียวใช้ครูกลุ่มสาระเดียวกันเท่านั้น ถ้าจะให้ครูต่างกลุ่มสอนแทน ให้แก้การลาเพิ่มใบงานก่อน' using errcode = '22023'; end if;
    v_reason := v_exc ->> 'reason'; v_exc_note := nullif(btrim(coalesce(v_exc ->> 'note', '')), '');
    if v_reason is null or v_reason not in ('coord', 'busy', 'pref', 'arranged', 'teach', 'other') then raise exception 'เลือกเหตุผลขอข้อยกเว้น' using errcode = '22023'; end if;
    if v_reason = 'other' and (v_exc_note is null or length(v_exc_note) < 3) then raise exception 'ระบุเหตุผลอื่น 3–200 ตัวอักษร' using errcode = '22023'; end if;
    if length(coalesce(v_exc_note, '')) > 200 then raise exception 'เหตุผลไม่เกิน 200 ตัวอักษร' using errcode = '22023'; end if;
  end if;
  if ((v_kind = 'sub' and x.kind = 'sub' and x.status = 'assigned' and x.sub_user = v_user)
     or (v_kind = 'swap' and x.kind = 'swap' and x.status = 'assigned' and x.sub_user = v_user and x.swap_day = v_d2 and x.swap_period = v_p2))
     and x.exception = v_flag and not v_flag
     or (v_kind = 'none' and x.kind = 'none' and x.note is not distinct from v_note)
     or (v_kind is null and x.status = 'waiting' and x.kind is null) then
    if v_kind is not null then update public.ss_subs set locked = true where id = x.id; end if;
    return jsonb_build_object('ok', true, 'same', true);
  end if;
  v_err := private.ss_swap_undo_err(x.id);
  if v_err <> '' then raise exception '%', v_err using errcode = '23P01'; end if;
  if v_kind = 'sub' then
    if v_user is null or v_user = x.orig_user then raise exception 'เลือกครูผู้สอนแทน' using errcode = '22023'; end if;
    v_err := private.ss_fit_err(x.id, 'sub', v_user);
    if v_err <> '' then raise exception '%', v_err using errcode = '22023'; end if;
    if not exists (select 1 from public.profiles pr where pr.id = v_user and pr.role not in ('pending', 'intern', 'parent', 'security')) then
      raise exception 'ไม่พบบัญชีครูนี้' using errcode = '22023'; end if;
    perform private.ss_lock_teachers(array[v_user || ':' || x.day]);
    v_busy := private.ss_busy(v_user, x.day, x.period, array[x.id]);
    if v_busy <> '' then raise exception '%', case v_busy when 'leave' then 'ครูคนนี้ลา / ไปราชการวันนั้น' when 'class' then 'ครูคนนี้ติดสอนตามตารางคาบนี้'
      when 'swap' then 'ครูคนนี้ติดสอนคาบที่แลกไว้' else 'ครูคนนี้ติดสอนแทนรายการอื่นคาบนี้' end using errcode = '23P01'; end if;
    v_err := private.ss_gate(x.id, 'sub', v_user, v_flag);
    if v_err <> '' then raise exception '%', v_err using errcode = '22023'; end if;
    update public.ss_subs set kind = 'sub', sub_user = v_user, status = 'assigned', note = null, locked = true, exception = v_flag,
      swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null, by_name = v_me, at = now(),
      log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'sub', 'by', v_me, 'actor', auth.uid(), 'owner', v_owner, 'to', v_user,
        'from', x.sub_user, 'exception', v_flag)) where id = x.id;
  elsif v_kind = 'swap' then
    v_err := private.ss_fit_err(x.id, 'swap', v_user);
    if v_err <> '' then raise exception '%', v_err using errcode = '22023'; end if;
    perform private.ss_lock_teachers(array[v_user || ':' || x.day, x.orig_user || ':' || v_d2]);
    select * into o from private.ss_swap_options(x.id) so
      where so.user_id = v_user and so.swap_day = v_d2 and so.swap_period = v_p2 limit 1;
    if o.user_id is null then raise exception 'แลกคาบนี้ไม่ได้: ครู คาบ หรือสถานที่ที่เลือกไม่ว่างแล้ว' using errcode = '23P01'; end if;
    v_err := private.ss_gate(x.id, 'swap', v_user, v_flag);
    if v_err <> '' then raise exception '%', v_err using errcode = '22023'; end if;
    update public.ss_subs set kind = 'swap', sub_user = o.user_id, status = 'assigned', note = null, locked = true, exception = v_flag,
      swap_day = o.swap_day, swap_period = o.swap_period, swap_grade = o.grade, swap_room = o.room, swap_subject = o.subject, by_name = v_me, at = now(),
      log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'swap', 'by', v_me, 'actor', auth.uid(), 'owner', v_owner, 'to', o.user_id,
        'from', x.sub_user, 'swap_day', o.swap_day, 'swap_period', o.swap_period, 'exception', v_flag)) where id = x.id;
  elsif v_kind = 'none' then
    if length(coalesce(v_note, '')) < 3 or length(v_note) > 200 then raise exception 'ระบุเหตุผล 3–200 ตัวอักษร' using errcode = '22023'; end if;
    update public.ss_subs set kind = 'none', sub_user = null, status = 'none', note = v_note, locked = true, exception = false,
      swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null, by_name = v_me, at = now(),
      log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'none', 'by', v_me, 'actor', auth.uid(), 'note', v_note, 'from', x.sub_user)) where id = x.id;
  else
    update public.ss_subs set kind = null, sub_user = null, status = 'waiting', note = null, locked = false, exception = false,
      swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null, by_name = v_me, at = now(),
      log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'reset', 'by', v_me, 'actor', auth.uid(), 'from', x.sub_user)) where id = x.id;
  end if;
  if v_flag then
    insert into private.ss_exceptions (item_id, reason, note, by_user, at) values (x.id, v_reason, v_exc_note, auth.uid(), now())
    on conflict (item_id) do update set reason = excluded.reason, note = excluded.note, by_user = excluded.by_user, at = now();
  else
    delete from private.ss_exceptions where item_id = x.id;
  end if;
  if v_flow <> 'draft' then perform private.ss_after_edit(x.id, x.sub_user); end if;
  return jsonb_build_object('ok', true, 'exception', v_flag);
end $function$;

-- 7. auto: draft only (C3), skip list (never stored), group priority, no exceptions
drop function if exists public.ss_auto(uuid, date, uuid);
create function public.ss_auto(p_leave uuid, p_day date default null, p_item uuid default null, p_skip uuid[] default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare it record; v_me text := private.ss_me(); best uuid; cand record; o record; out jsonb := '[]'; v_flow text; v_form boolean;
  v_skip uuid[] := coalesce(p_skip, '{}'); v_in boolean; v_in_free boolean; v_sw_in boolean;
begin
  perform private.ss_need_leave(p_leave);
  if cardinality(v_skip) > 300 then raise exception 'รายชื่อที่ข้ามมากเกินไป' using errcode = '22023'; end if;
  select flow, form into v_flow, v_form from public.ss_leaves where id = p_leave and status = 'active' for update;
  if not found then raise exception 'ไม่พบการลานี้ หรือถูกยกเลิกแล้ว' using errcode = 'P0002'; end if;
  if not v_form then raise exception 'การลานี้บันทึกแบบเดิม ใช้ตารางรายวันจัดครูแทน' using errcode = '22023'; end if;
  if v_flow <> 'draft' then raise exception 'ยืนยันและประกาศแล้ว จัดอัตโนมัติไม่ได้ เปลี่ยนครูทีละคาบแทน' using errcode = '22023'; end if;
  for it in select * from public.ss_subs s where s.leave_id = p_leave and s.status <> 'cancelled' and not s.locked
              and (p_day is null or s.day = p_day) and (p_item is null or s.id = p_item) order by s.day, s.period, s.grade, s.room for update loop
    if private.ss_swap_undo_err(it.id) <> '' then
      out := out || jsonb_build_array(jsonb_build_object('id', it.id, 'kind', it.kind, 'user', it.sub_user, 'kept', true));
      continue;
    end if;
    best := null; o := null;
    -- in-group candidates that are free count even when skipped: skipping never opens other groups
    select coalesce(bool_or(k.same_dept and k.busy = ''), false), coalesce(bool_or(k.same_dept and k.busy = '' and k.has_tt and not (k.user_id = any (v_skip))), false)
      into v_in, v_in_free from private.ss_rank2(it.id) k;
    for cand in select k.user_id from private.ss_rank2(it.id) k where k.busy = '' and k.has_tt and not (k.user_id = any (v_skip))
                  and (k.same_dept or not v_in) and private.ss_fit_err(it.id, 'sub', k.user_id) = '' limit 15 loop
      perform private.ss_lock_teachers(array[cand.user_id || ':' || it.day]);
      if private.ss_busy(cand.user_id, it.day, it.period, array[it.id]) = '' then best := cand.user_id; exit; end if;
    end loop;
    if best is not null then
      if not (it.kind = 'sub' and it.status = 'assigned' and it.sub_user = best and not it.exception) then
        update public.ss_subs set kind = 'sub', sub_user = best, status = 'assigned', note = null, exception = false,
          swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null, by_name = v_me, at = now(),
          log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'auto', 'by', v_me, 'actor', auth.uid(), 'to', best, 'from', it.sub_user)) where id = it.id;
        delete from private.ss_exceptions where item_id = it.id;
      end if;
      out := out || jsonb_build_array(jsonb_build_object('id', it.id, 'kind', 'sub', 'user', best));
      continue;
    end if;
    select exists (select 1 from private.ss_swap_options(it.id) so where so.same_dept) into v_sw_in;
    select * into o from private.ss_swap_options(it.id) so where not (so.user_id = any (v_skip)) and (so.same_dept or not v_sw_in)
      and private.ss_fit_err(it.id, 'swap', so.user_id) = '' limit 1;
    if o.user_id is not null then
      perform private.ss_lock_teachers(array[o.user_id || ':' || it.day, it.orig_user || ':' || o.swap_day]);
      if private.ss_busy(o.user_id, it.day, it.period, array[it.id]) <> '' or private.ss_busy(it.orig_user, o.swap_day, o.swap_period, array[it.id]) <> '' then
        o := null;
      end if;
    end if;
    if o.user_id is not null then
      if not (it.kind = 'swap' and it.status = 'assigned' and it.sub_user = o.user_id and it.swap_day = o.swap_day and it.swap_period = o.swap_period and not it.exception) then
        update public.ss_subs set kind = 'swap', sub_user = o.user_id, status = 'assigned', note = null, exception = false,
          swap_day = o.swap_day, swap_period = o.swap_period, swap_grade = o.grade, swap_room = o.room, swap_subject = o.subject, by_name = v_me, at = now(),
          log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'auto', 'by', v_me, 'actor', auth.uid(), 'to', o.user_id, 'from', it.sub_user,
            'swap_day', o.swap_day, 'swap_period', o.swap_period)) where id = it.id;
        delete from private.ss_exceptions where item_id = it.id;
      end if;
      out := out || jsonb_build_array(jsonb_build_object('id', it.id, 'kind', 'swap', 'user', o.user_id));
    else
      if not (it.status = 'waiting' and it.kind is null) then
        update public.ss_subs set kind = null, sub_user = null, status = 'waiting', note = null, exception = false,
          swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null, by_name = v_me, at = now() where id = it.id;
        delete from private.ss_exceptions where item_id = it.id;
      end if;
      out := out || jsonb_build_array(jsonb_build_object('id', it.id, 'kind', null,
        'reasons', private.ss_reasons(it.id) || jsonb_build_object('skipped_all', v_in and not v_in_free)));
    end if;
  end loop;
  return jsonb_build_object('items', out);
end $function$;
revoke all on function public.ss_auto(uuid, date, uuid, uuid[]) from public, anon;
grant execute on function public.ss_auto(uuid, date, uuid, uuid[]) to authenticated;

-- 8. publish: re-check group gate and places of every row (R6)
create or replace function public.ss_publish(p_leave uuid) returns jsonb language plpgsql security definer set search_path = '' as $function$
declare l public.ss_leaves; n int; x record; v text; u uuid; k int; v_pl text;
begin
  perform private.ss_need_leave(p_leave);
  select * into l from public.ss_leaves where id = p_leave and status = 'active' for update;
  if not found then raise exception 'ไม่พบการลานี้ หรือถูกยกเลิกแล้ว' using errcode = 'P0002'; end if;
  if not l.form then raise exception 'การลานี้บันทึกแบบเดิม ใช้ตารางรายวันจัดครูแทน' using errcode = '22023'; end if;
  if l.flow <> 'draft' then raise exception 'ประกาศไปแล้ว' using errcode = '22023'; end if;
  select count(*) into n from public.ss_subs where leave_id = p_leave and status = 'waiting';
  if n > 0 then raise exception 'ยังมีคาบรอจัด % คาบ จัดให้ครบหรือเลือกไม่จัดก่อนประกาศ', n using errcode = '22023'; end if;
  perform private.ss_lock_teachers(array(select s.sub_user || ':' || s.day from public.ss_subs s where s.leave_id = p_leave and s.status = 'assigned'
    union select s.orig_user || ':' || s.swap_day from public.ss_subs s where s.leave_id = p_leave and s.status = 'assigned' and s.kind = 'swap'));
  for x in select * from public.ss_subs where leave_id = p_leave and status = 'assigned' for update loop
    v := private.ss_busy(x.sub_user, x.day, x.period, array[x.id]);
    if v = '' and x.kind = 'swap' then
      v := private.ss_busy(x.orig_user, x.swap_day, x.swap_period, array[x.id]);
      if v = '' and exists (select 1 from public.ss_leaves z where z.user_id = x.sub_user and z.status = 'active' and x.swap_day between z.from_date and z.to_date) then
        v := 'leave'; end if;
    end if;
    if v <> '' then raise exception 'ประกาศไม่ได้: % คาบ % ม.%/% มีครูไม่ว่างแล้ว จัดคาบนี้ใหม่', to_char(x.day, 'DD/MM'), x.period, x.grade, x.room using errcode = '23P01'; end if;
    v := private.ss_fit_err(x.id, x.kind, x.sub_user);
    if v = '' then v := private.ss_gate(x.id, x.kind, x.sub_user, x.exception); end if;
    if v <> '' then raise exception 'ประกาศไม่ได้: % คาบ % ม.%/% — %', to_char(x.day, 'DD/MM'), x.period, x.grade, x.room, v using errcode = '22023'; end if;
    if x.kind = 'swap' then
      select sl.place into v_pl from public.tt_slots sl, private.ss_term() c where sl.year = c.y and sl.term = c.t and sl.kind = 'class'
        and sl.grade = x.swap_grade and sl.room = x.swap_room and sl.day = extract(isodow from x.swap_day)::int and sl.period = x.swap_period limit 1;
      v := private.ss_place_err(v_pl, x.day, x.period, x.grade, x.room, array[x.id]);
      if v = '' then v := private.ss_place_err(x.place, x.swap_day, x.swap_period, x.grade, x.room, array[x.id]); end if;
      if v <> '' then raise exception 'ประกาศไม่ได้: % คาบ % ม.%/% — %', to_char(x.day, 'DD/MM'), x.period, x.grade, x.room, v using errcode = '23P01'; end if;
    end if;
  end loop;
  update public.ss_leaves set flow = 'published', published_at = now(), published_by = auth.uid(), rev = rev + 1, returned_note = null, returned_by = null, returned_at = null where id = p_leave;
  for u, k in select s.sub_user, count(*) from public.ss_subs s where s.leave_id = p_leave and s.status = 'assigned' group by s.sub_user loop
    perform private.push_notify(array[u], case when l.subject_kind is null then 'จัดสอนแทน: คุณมีคาบสอนแทน' else 'จัดสอนแทน: มีคาบให้ลงชื่อรับทราบ' end,
      'แทน / แลกคาบ ' || k || ' คาบ · แตะเพื่อดู', case when l.subject_kind is null then '#/sub/mine' else '#/sub/form/' || p_leave end,
      case when l.subject_kind is null then 'sub-assigned' else 'sub-sign' end);
  end loop;
  update public.ss_subs set notified_rev = l.rev + 1 where leave_id = p_leave and status = 'assigned';
  if l.subject_kind is not null then
    perform private.push_notify(array[l.user_id], 'จัดสอนแทน: ลงชื่อผู้ขออนุญาต', 'แบบจัดสอนแทน / แลกคาบ · แตะเพื่อลงชื่อ', '#/sub/form/' || p_leave, 'sub-sign');
  end if;
  return jsonb_build_object('ok', true);
end $function$;

-- 9. who may sign: never the leave's owner (8.3); no entitled signer = stays waiting
create or replace function private.ss_heads_of(p_leave uuid) returns uuid[] language sql stable security definer set search_path = '' as $function$
  select case when exists (select 1 from public.ss_leaves l join public.ss_people pp on pp.user_id = l.user_id join public.ss_heads h on h.dept = pp.dept where l.id = p_leave)
    then coalesce((select array_agg(h.user_id) from public.ss_leaves l join public.ss_people pp on pp.user_id = l.user_id join public.ss_heads h on h.dept = pp.dept
                   where l.id = p_leave and h.user_id <> l.user_id), '{}')
    else coalesce((select array_agg(pr.id) from public.profiles pr, public.ss_leaves l where l.id = p_leave and pr.id <> l.user_id
                   and coalesce((pr.app_access ->> 'acad_admin')::boolean, false) and pr.role not in ('pending', 'intern', 'parent', 'security')), '{}') end $function$;

create or replace function private.ss_sign_turn(p_leave uuid, p_role text, p_item uuid, p_uid uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $function$
declare l public.ss_leaves;
begin
  select * into l from public.ss_leaves where id = p_leave;
  if not found or l.status <> 'active' or l.flow <> 'published' or l.subject_kind is null or p_uid is null then return false; end if;
  if p_role = 'row' then
    return exists (select 1 from public.ss_subs x where x.id = p_item and x.leave_id = p_leave and x.status = 'assigned'
                   and x.kind in ('sub', 'swap') and x.sub_user = p_uid and x.signed_at is null);
  elsif p_role = 'requester' then
    return l.user_id = p_uid and not exists (select 1 from public.ss_signs s where s.leave_id = p_leave and s.role = 'requester');
  elsif p_role in ('head', 'deputy') and p_uid = l.user_id then
    return false;                                         -- never approve your own request, in any role (8.3)
  elsif p_role = 'head' then
    if not exists (select 1 from public.ss_signs s where s.leave_id = p_leave and s.role = 'requester')
       or exists (select 1 from public.ss_signs s where s.leave_id = p_leave and s.role = 'head') then return false; end if;
    return p_uid = any (private.ss_heads_of(p_leave));
  elsif p_role = 'deputy' then
    return exists (select 1 from public.ss_signs s where s.leave_id = p_leave and s.role = 'head')
       and not exists (select 1 from public.ss_signs s where s.leave_id = p_leave and s.role = 'deputy')
       and exists (select 1 from public.ss_settings st where st.id = 1 and st.deputy_user = p_uid);
  end if;
  return false;
end $function$;

create function private.ss_admins_except(p_user uuid) returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(pr.id), '{}') from public.profiles pr where pr.id <> p_user
    and coalesce((pr.app_access ->> 'acad_admin')::boolean, false) and pr.role not in ('pending', 'intern', 'parent', 'security') $$;
revoke all on function private.ss_admins_except(uuid) from public, anon, authenticated;

-- 10. sign: reject reason optional (C1), accept re-checks, head turns down one exception period, nobody-entitled notice
create or replace function public.ss_sign(p_leave uuid, p_role text, p_item uuid, p_decision text, p_note text, p_path text, p_rev integer)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare l public.ss_leaves; v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_done boolean; v_me uuid := auth.uid(); v_rows uuid[]; v_who text; v_x public.ss_subs;
  v_heads uuid[]; v_dep uuid; v_pl text; v_err text;
begin
  if v_me is null or not coalesce(private.is_staff(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into l from public.ss_leaves where id = p_leave for update;
  if not found then raise exception 'ไม่พบแบบฟอร์มนี้' using errcode = 'P0002'; end if;
  if p_rev is null or p_rev <> l.rev then raise exception 'แบบฟอร์มมีการแก้ไขหลังจากที่เปิดหน้านี้ โหลดหน้าใหม่แล้วตรวจอีกครั้งก่อนลงชื่อ' using errcode = 'PT409'; end if;
  if p_role not in ('row', 'requester', 'head', 'deputy') or not private.ss_sign_turn(p_leave, p_role, p_item, v_me) then
    raise exception 'ยังไม่ถึงลำดับลงชื่อของคุณ หรือคุณไม่ใช่ผู้ลงชื่อช่องนี้' using errcode = '42501'; end if;
  v_rows := array(select distinct x.sub_user from public.ss_subs x where x.leave_id = p_leave and x.status = 'assigned' and x.sub_user is not null);
  if length(coalesce(v_note, '')) > 200 then raise exception 'ข้อความไม่เกิน 200 ตัวอักษร' using errcode = '22023'; end if;
  -- the chosen teacher turns the period down (reason optional, C1)
  if p_role = 'row' and p_decision = 'deny' then
    v_who := private.ss_swap_undo_err(p_item);
    if v_who <> '' then raise exception '%', v_who using errcode = '23P01'; end if;
    select * into v_x from public.ss_subs where id = p_item for update;
    select coalesce(name, email) into v_who from public.profiles where id = v_me;
    update public.ss_subs set kind = null, sub_user = null, status = 'waiting', note = null, locked = false, exception = false,
      swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null, by_name = v_who, at = now(),
      log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'reject', 'by', v_who, 'from', v_me, 'note', v_note)) where id = p_item;
    delete from private.ss_exceptions where item_id = p_item;
    perform private.ss_after_edit(p_item, null);
    perform private.push_notify(array(select distinct u from unnest(array[l.user_id, l.by_user]) u where u is not null and u <> v_me),
      'จัดสอนแทน: ครูปฏิเสธ' || case when v_x.kind = 'swap' then 'การแลกคาบ' else 'คาบสอนแทน' end,
      left(coalesce(v_who, '') || ' · ' || to_char(v_x.day, 'DD/MM') || ' คาบ ' || v_x.period || ' ม.' || v_x.grade || '/' || v_x.room
        || coalesce(' · เหตุผล: ' || v_note, '') || ' · เลือกครูใหม่', 300),
      '#/sub/leave/' || p_leave, 'sub-rejected');
    return jsonb_build_object('ok', true, 'flow', 'published');
  end if;
  -- the head does not approve the exception of ONE period: that period goes back, the others keep their signatures (5.5)
  if p_role = 'head' and p_decision = 'deny_exc' then
    select * into v_x from public.ss_subs where id = p_item and leave_id = p_leave for update;
    if not found or not v_x.exception or v_x.status <> 'assigned' then raise exception 'คาบนี้ไม่ได้ขอข้อยกเว้น' using errcode = '22023'; end if;
    v_who := private.ss_swap_undo_err(p_item);
    if v_who <> '' then raise exception '%', v_who using errcode = '23P01'; end if;
    select coalesce(name, email) into v_who from public.profiles where id = v_me;
    update public.ss_subs set kind = null, sub_user = null, status = 'waiting', note = null, locked = false, exception = false,
      swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null, by_name = v_who, at = now(),
      log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'deny_exc', 'by', v_who, 'actor', v_me, 'note', v_note)) where id = p_item;
    delete from private.ss_exceptions where item_id = p_item;
    perform private.ss_after_edit(p_item, v_x.sub_user);
    perform private.push_notify(array(select distinct u from unnest(array[l.user_id, l.by_user]) u where u is not null and u <> v_me),
      'จัดสอนแทน: หัวหน้ากลุ่มสาระไม่อนุมัติข้อยกเว้น',
      left(to_char(v_x.day, 'DD/MM') || ' คาบ ' || v_x.period || ' ม.' || v_x.grade || '/' || v_x.room || coalesce(' · ' || v_note, '') || ' · เลือกครูใหม่', 300),
      '#/sub/leave/' || p_leave, 'sub-denied');
    return jsonb_build_object('ok', true, 'flow', 'published');
  end if;
  if p_role in ('head', 'deputy') and p_decision = 'deny' then
    if v_note is null or length(v_note) < 3 then raise exception 'ระบุเหตุผลที่ไม่อนุมัติ 3–200 ตัวอักษร' using errcode = '22023'; end if;
    select coalesce(name, email) into v_who from public.profiles where id = v_me;
    delete from public.ss_signs where leave_id = p_leave;
    update public.ss_subs set sign_path = null, signed_at = null where leave_id = p_leave and signed_at is not null;
    update public.ss_leaves set flow = 'draft', rev = rev + 1, returned_note = v_note, returned_at = now(),
           returned_by = coalesce(v_who, '') || ' (' || case when p_role = 'head' then 'หัวหน้ากลุ่มสาระ' else 'รองผู้อำนวยการ' end || ')'
     where id = p_leave;
    perform private.push_notify(array[l.user_id], 'จัดสอนแทน: ไม่อนุมัติ · ส่งกลับให้แก้ไข', left('เหตุผล: ' || v_note, 300), '#/sub/leave/' || p_leave, 'sub-denied');
    if cardinality(v_rows) > 0 then
      perform private.push_notify(v_rows, 'จัดสอนแทน: แบบจัดสอนแทนที่คุณรับคาบไม่อนุมัติ', 'ครูผู้ลาจะแก้ไขแล้วส่งใหม่ · แตะเพื่อดู', '#/sub', 'sub-denied');
    end if;
    return jsonb_build_object('ok', true, 'flow', 'draft');
  end if;
  if p_path is null or p_path !~ ('^' || p_leave || '/' || case when p_role = 'row' then p_item::text else p_role end || '-[a-z0-9]{6,20}\.jpg$')
     or not private.acad_file_owned('ss-signs', p_path, v_me) then
    raise exception 'ไฟล์ลายมือชื่อไม่ถูกต้อง วาดลายมือชื่อแล้วกดบันทึกใหม่' using errcode = '22023'; end if;
  if p_role in ('head', 'deputy') then
    if p_decision is null or p_decision not in ('allow', 'other') then raise exception 'เลือกความเห็น' using errcode = '22023'; end if;
    if p_decision = 'other' and (v_note is null or length(v_note) < 3) then raise exception 'ระบุความเห็นอื่น 3–200 ตัวอักษร' using errcode = '22023'; end if;
  end if;
  if p_role = 'row' then
    -- accept: the teacher, the class time and the place must still be free (R6)
    select * into v_x from public.ss_subs where id = p_item for update;
    perform private.ss_lock_teachers(array[v_x.sub_user || ':' || v_x.day] || case when v_x.kind = 'swap' then array[v_x.orig_user || ':' || v_x.swap_day] else '{}'::text[] end);
    v_err := private.ss_busy(v_x.sub_user, v_x.day, v_x.period, array[v_x.id]);
    if v_err = '' and v_x.kind = 'swap' then v_err := private.ss_busy(v_x.orig_user, v_x.swap_day, v_x.swap_period, array[v_x.id]); end if;
    if v_err <> '' then raise exception 'ตอบรับไม่ได้: คาบนี้มีรายการอื่นซ้อนแล้ว แจ้งครูผู้ขอให้เลือกใหม่' using errcode = '23P01'; end if;
    if v_x.kind = 'swap' then
      select sl.place into v_pl from public.tt_slots sl, private.ss_term() c where sl.year = c.y and sl.term = c.t and sl.kind = 'class'
        and sl.grade = v_x.swap_grade and sl.room = v_x.swap_room and sl.day = extract(isodow from v_x.swap_day)::int and sl.period = v_x.swap_period limit 1;
      v_err := private.ss_place_err(v_pl, v_x.day, v_x.period, v_x.grade, v_x.room, array[v_x.id]);
      if v_err = '' then v_err := private.ss_place_err(v_x.place, v_x.swap_day, v_x.swap_period, v_x.grade, v_x.room, array[v_x.id]); end if;
      if v_err <> '' then raise exception 'ตอบรับไม่ได้: %', v_err using errcode = '23P01'; end if;
    end if;
    update public.ss_subs set sign_path = p_path, signed_at = now() where id = p_item;
  else
    insert into public.ss_signs (leave_id, role, user_id, decision, note, sign_path)
    values (p_leave, p_role, v_me, case when p_role in ('head', 'deputy') then p_decision end, case when p_decision = 'other' then v_note end, p_path);
  end if;
  if p_role = 'requester' then
    v_heads := private.ss_heads_of(p_leave);
    if cardinality(v_heads) > 0 then
      perform private.push_notify(v_heads, 'จัดสอนแทน: แบบฟอร์มรอหัวหน้ากลุ่มสาระลงนาม', 'แตะเพื่อดูแบบจัดสอนแทน', '#/sub/form/' || p_leave, 'sub-sign');
    else
      perform private.push_notify(private.ss_admins_except(l.user_id), 'จัดสอนแทน: ไม่มีผู้ลงนามขั้นหัวหน้ากลุ่มสาระ',
        'ครูผู้ลาเป็นหัวหน้ากลุ่มสาระเอง · ตั้งหัวหน้ากลุ่มสาระเพิ่มที่ จัดสอนแทน → ตั้งค่า', '#/sub?tab=settings', 'sub-nosigner');
    end if;
  elsif p_role = 'head' then
    select deputy_user into v_dep from public.ss_settings where id = 1;
    if v_dep is not null and v_dep <> l.user_id then
      perform private.push_notify(array[v_dep], 'จัดสอนแทน: แบบฟอร์มรอรองผู้อำนวยการอนุญาต', 'แตะเพื่อดูแบบจัดสอนแทน', '#/sub/form/' || p_leave, 'sub-sign');
    else
      perform private.push_notify(private.ss_admins_except(l.user_id), 'จัดสอนแทน: ไม่มีผู้ลงนามขั้นรองผู้อำนวยการ',
        'ยังไม่ได้ตั้ง หรือผู้ที่ตั้งไว้เป็นครูผู้ลาเอง · ตั้งที่ จัดสอนแทน → ตั้งค่า', '#/sub?tab=settings', 'sub-nosigner');
    end if;
  elsif p_role = 'deputy' then
    perform private.push_notify(array(select distinct u from unnest(array[l.user_id] || v_rows) u where u is not null),
      'จัดสอนแทน: อนุมัติแล้ว', 'รองผู้อำนวยการอนุญาตแบบจัดสอนแทน / แลกคาบแล้ว · แตะเพื่อดู', '#/sub/form/' || p_leave, 'sub-approved');
  end if;
  v_done := exists (select 1 from public.ss_signs where leave_id = p_leave and role = 'requester')
    and exists (select 1 from public.ss_signs where leave_id = p_leave and role = 'head')
    and exists (select 1 from public.ss_signs where leave_id = p_leave and role = 'deputy')
    and not exists (select 1 from public.ss_subs where leave_id = p_leave and status = 'waiting')
    and not exists (select 1 from public.ss_subs where leave_id = p_leave and status = 'assigned' and signed_at is null);
  if v_done then
    update public.ss_leaves set flow = 'signed' where id = p_leave;
    if l.by_user is not null and l.by_user <> l.user_id then
      perform private.push_notify(array[l.by_user], 'จัดสอนแทน: แบบฟอร์มลงนามครบแล้ว', 'พิมพ์ได้ · แตะเพื่อดู', '#/sub/form/' || p_leave, 'sub-signed');
    end if;
  end if;
  return jsonb_build_object('ok', true, 'flow', case when v_done then 'signed' else l.flow end);
end $function$;

-- 11. form: exception flag + reason by right (4 / 9)
create or replace function public.ss_form(p_leave uuid) returns jsonb language plpgsql security definer set search_path = '' as $function$
declare l public.ss_leaves; c record; v_me uuid := auth.uid(); v_dept text; v_cat boolean; v_txt boolean;
begin
  if v_me is null or not private.ss_form_read(p_leave) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into l from public.ss_leaves where id = p_leave;
  select * into c from private.ss_term();
  select dept into v_dept from public.ss_people where user_id = l.user_id;
  -- reason text: owner and the signers of this leave; reason category: also arrangers
  v_txt := l.user_id = v_me or v_me = any (private.ss_heads_of(p_leave))
    or exists (select 1 from public.ss_settings st where st.id = 1 and st.deputy_user = v_me);
  v_cat := v_txt or coalesce(private.ss_arranger(), false);
  return jsonb_build_object(
    'leave', jsonb_build_object('id', l.id, 'user_id', l.user_id, 'kind', l.kind, 'subject_kind', l.subject_kind, 'from_date', l.from_date,
      'to_date', l.to_date, 'order_no', l.order_no, 'order_date', l.order_date, 'position', l.position, 'rank', l.rank, 'ways', l.ways,
      'flow', l.flow, 'rev', l.rev, 'form', l.form, 'status', l.status, 'published_at', l.published_at, 'returned_note', l.returned_note, 'returned_by', l.returned_by, 'returned_at', l.returned_at) || jsonb_build_object('name', (select coalesce(name, email) from public.profiles where id = l.user_id), 'dept', v_dept,
      'days', (select count(*) from generate_series(l.from_date, l.to_date, interval '1 day') g where extract(isodow from g) between 1 and 5)),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'day', x.day, 'period', x.period, 'grade', x.grade, 'room', x.room,
        'subject', x.subject, 'place', x.place, 'kind', x.kind, 'status', x.status, 'note', x.note, 'locked', x.locked,
        'sub_user', x.sub_user, 'sub_name', (select coalesce(name, email) from public.profiles where id = x.sub_user),
        'swap_day', x.swap_day, 'swap_period', x.swap_period, 'swap_grade', x.swap_grade, 'swap_room', x.swap_room, 'swap_subject', x.swap_subject,
        'swap_place', (select string_agg(distinct sl.place, ', ') from public.tt_slots sl where sl.year = c.y and sl.term = c.t and sl.kind = 'class'
          and sl.grade = x.swap_grade and sl.room = x.swap_room and sl.day = extract(isodow from x.swap_day)::int and sl.period = x.swap_period),
        'starts', to_char(tp.starts, 'HH24:MI'), 'ends', to_char(tp.ends, 'HH24:MI'), 'sign_path', x.sign_path, 'signed_at', x.signed_at,
        'exception', x.exception,
        'exc_reason', case when x.exception and v_cat then private.ss_exc_label(e.reason) end,
        'exc_note', case when x.exception and v_txt then e.note end,
        'run', case when x.status = 'assigned' then private.ss_run(private.ss_day_periods(x.sub_user, x.day)) end)
        order by x.day, x.period, x.grade, x.room)
      from public.ss_subs x left join public.tt_periods tp on tp.year = c.y and tp.term = c.t and tp.period = x.period
        left join private.ss_exceptions e on e.item_id = x.id
      where x.leave_id = p_leave and x.status <> 'cancelled'), '[]'),
    'signs', coalesce((select jsonb_agg(jsonb_build_object('role', s.role, 'user_id', s.user_id, 'name', (select coalesce(name, email) from public.profiles where id = s.user_id),
        'decision', s.decision, 'note', s.note, 'sign_path', s.sign_path, 'at', s.at)) from public.ss_signs s where s.leave_id = p_leave), '[]'),
    'heads', coalesce((select jsonb_agg(coalesce(pr.name, pr.email)) from public.ss_heads h join public.profiles pr on pr.id = h.user_id where h.dept = v_dept), '[]'),
    'deputy', (select jsonb_build_object('name', st.deputy_name, 'set', st.deputy_user is not null) from public.ss_settings st where st.id = 1),
    'max_run', (select max_run from public.ss_settings where id = 1),
    'can', jsonb_build_object('arrange', coalesce(private.ss_arranger(), false) or (l.user_id = v_me and l.status = 'active' and l.form), 'own', l.user_id = v_me,
      'rows', coalesce((select jsonb_agg(x.id) from public.ss_subs x where x.leave_id = p_leave and private.ss_sign_turn(p_leave, 'row', x.id, v_me)), '[]'),
      'requester', private.ss_sign_turn(p_leave, 'requester', null, v_me),
      'head', private.ss_sign_turn(p_leave, 'head', null, v_me),
      'deputy', private.ss_sign_turn(p_leave, 'deputy', null, v_me)));
end $function$;

-- 12. list + choices
do $mig$
declare d text;
begin
  d := replace(pg_get_functiondef('public.ss_list(date,date)'::regprocedure), chr(13), '');
  if position('''need_sign'', l.subject_kind is not null,' in d) = 0 then raise exception 'ss_list patch spot missing'; end if;
  d := replace(d, '''need_sign'', l.subject_kind is not null,', '''need_sign'', l.subject_kind is not null, ''exception'', s.exception,');
  execute d;
end $mig$;

create or replace function public.ss_choices(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $function$
begin
  perform private.ss_need_item(p_id);
  if not exists (select 1 from public.ss_subs where id = p_id) then raise exception 'ไม่พบรายการ' using errcode = 'P0002'; end if;
  return jsonb_build_object(
    'sub', coalesce((select jsonb_agg(to_jsonb(k)) from private.ss_rank2(p_id) k), '[]'),
    'swap', coalesce((select jsonb_agg(to_jsonb(o)) from private.ss_swap_options(p_id) o), '[]'),
    'reasons', private.ss_reasons(p_id),
    'ways', (select l.ways from public.ss_subs x join public.ss_leaves l on l.id = x.leave_id where x.id = p_id),
    'orig_dept', (select pp.dept from public.ss_subs x join public.ss_people pp on pp.user_id = x.orig_user where x.id = p_id),
    'exception', (select jsonb_build_object('on', x.exception, 'reason', e.reason, 'note', case when l.user_id = auth.uid() then e.note end)
                  from public.ss_subs x join public.ss_leaves l on l.id = x.leave_id left join private.ss_exceptions e on e.item_id = x.id where x.id = p_id),
    'max_run', (select max_run from public.ss_settings where id = 1));
end $function$;

-- grants (definer functions recreated above keep no anon right)
revoke all on function public.ss_choose(uuid, jsonb), public.ss_publish(uuid), public.ss_sign(uuid, text, uuid, text, text, text, integer),
  public.ss_form(uuid), public.ss_choices(uuid), public.ss_list(date, date) from public, anon;
grant execute on function public.ss_choose(uuid, jsonb), public.ss_publish(uuid), public.ss_sign(uuid, text, uuid, text, text, text, integer),
  public.ss_form(uuid), public.ss_choices(uuid), public.ss_list(date, date) to authenticated;
revoke all on function private.ss_exc_label(text) from public, anon, authenticated;
