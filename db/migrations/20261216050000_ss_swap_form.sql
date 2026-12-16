-- จัดสอนแทน + แลกคาบ + signed form, part 1 (16 Dec 2026). Spec: docs/superpowers/specs/2026-12-16-substitute-swap-design.md
-- Columns, settings / heads / signs tables, one clash check (ss_busy) that knows swaps, the owner's ranking (ss_rank2),
-- swap options and the "nobody fits" reasons. Old ss_rank stays for the old ss_auto(date) / day screen.

alter table public.ss_leaves
  add column form boolean not null default false,
  add column subject_kind text check (subject_kind in ('duty', 'personal', 'study')),
  add column order_no text check (length(order_no) <= 20),
  add column order_date date,
  add column position text check (length(position) <= 100),
  add column rank text check (length(rank) <= 100),
  add column ways text[] not null default '{}' check (ways <@ array['sub', 'swap', 'worksheet']),
  add column flow text not null default 'draft' check (flow in ('draft', 'published', 'signed')),
  add column published_at timestamptz,
  add column published_by uuid,
  add column rev int not null default 0;

alter table public.ss_subs
  add column kind text check (kind in ('sub', 'swap', 'none')),
  add column swap_day date,
  add column swap_period int,
  add column swap_grade int,
  add column swap_room int,
  add column swap_subject text,
  add column locked boolean not null default false,
  add column sign_path text,
  add column signed_at timestamptz,
  add column notified_rev int not null default 0,
  add constraint ss_subs_swap_fields check (kind is distinct from 'swap' or (swap_day is not null and swap_period is not null and swap_grade is not null and swap_room is not null));
create index ss_subs_swap on public.ss_subs (orig_user, swap_day, swap_period) where kind = 'swap';

create table public.ss_settings (
  id int primary key check (id = 1),
  max_run int not null default 3 check (max_run between 1 and 8),
  deputy_user uuid references public.profiles(id) on delete set null,
  deputy_name text not null default 'นายยุทธนา กองโค' check (length(deputy_name) between 1 and 100),
  by_name text, at timestamptz not null default now());
insert into public.ss_settings (id) values (1);

create table public.ss_heads (
  dept text not null check (length(dept) between 1 and 40),
  user_id uuid not null references public.profiles(id) on delete cascade,
  by_name text, at timestamptz not null default now(),
  primary key (dept, user_id));

create table public.ss_signs (
  leave_id uuid not null references public.ss_leaves(id) on delete cascade,
  role text not null check (role in ('requester', 'head', 'deputy')),
  user_id uuid not null,
  decision text check (decision in ('allow', 'other')),
  note text check (length(note) <= 200),
  sign_path text not null,
  at timestamptz not null default now(),
  unique (leave_id, role));

alter table public.ss_settings enable row level security;
alter table public.ss_heads enable row level security;
alter table public.ss_signs enable row level security;
revoke all on public.ss_settings, public.ss_heads, public.ss_signs from anon, authenticated;
grant select on public.ss_settings, public.ss_heads, public.ss_signs to authenticated;

-- who may read a leave's form: arranger, the leave teacher, a row signer, a head of the teacher's กลุ่มสาระ, the deputy
create or replace function private.ss_form_read(p_leave uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_staff(), false) and (
    private.ss_arranger()
    or exists (select 1 from public.ss_leaves l where l.id = p_leave and l.user_id = auth.uid())
    or exists (select 1 from public.ss_subs x where x.leave_id = p_leave and x.sub_user = auth.uid() and x.status = 'assigned')
    or exists (select 1 from public.ss_leaves l join public.ss_people pp on pp.user_id = l.user_id join public.ss_heads h on h.dept = pp.dept
               where l.id = p_leave and h.user_id = auth.uid())
    or exists (select 1 from public.ss_settings s where s.deputy_user = auth.uid())) $$;
revoke all on function private.ss_form_read(uuid) from public, anon;
grant execute on function private.ss_form_read(uuid) to authenticated;

create policy "staff read ss_settings" on public.ss_settings for select to authenticated using ((select private.is_staff()));
create policy "staff read ss_heads" on public.ss_heads for select to authenticated using ((select private.is_staff()));
create policy "form readers" on public.ss_signs for select to authenticated using (private.ss_form_read(leave_id));
create policy "staff only" on public.ss_settings as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff only" on public.ss_heads as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff only" on public.ss_signs as restrictive for select to authenticated using ((select private.is_staff()));
create trigger zz_readonly_guard before insert or update or delete on public.ss_settings for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.ss_heads for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.ss_signs for each statement execute function private.readonly_guard();

-- longest run of consecutive period numbers
create or replace function private.ss_run(p int[]) returns int
language sql immutable set search_path = '' as $$
  select coalesce(max(cnt), 0)::int from (
    select count(*) cnt from (select v, v - row_number() over (order by v) g from (select distinct unnest(p) v) a) b group by g) c $$;
alter function private.ss_run(int[]) security definer;
revoke all on function private.ss_run(int[]) from public, anon, authenticated;

-- periods a person teaches on a date: timetable classes not swapped away + assigned cover (sub or swap partner) + swapped-in classes
create or replace function private.ss_day_periods(p_user uuid, p_day date, p_except uuid[] default '{}') returns int[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct p order by p), '{}') from (
    select s.period p from public.tt_slots s
      join public.tt_teachers n on n.year = s.year and n.term = s.term and n.name = s.teacher and n.confirmed and n.user_id = p_user
      cross join private.ss_term() c
      where s.year = c.y and s.term = c.t and s.kind = 'class' and s.day = extract(isodow from p_day)::int
        and not exists (select 1 from public.ss_subs x where x.kind = 'swap' and x.status = 'assigned' and x.sub_user = p_user
          and x.swap_day = p_day and x.swap_period = s.period and x.swap_grade = s.grade and x.swap_room = s.room and not (x.id = any (p_except)))
    union select x.period from public.ss_subs x where x.sub_user = p_user and x.day = p_day and x.status = 'assigned' and not (x.id = any (p_except))
    union select x.swap_period from public.ss_subs x where x.orig_user = p_user and x.kind = 'swap' and x.status = 'assigned' and x.swap_day = p_day
      and not (x.id = any (p_except))) z $$;
revoke all on function private.ss_day_periods(uuid, date, uuid[]) from public, anon, authenticated;

-- why a person cannot take period p of day d ('' = free): leave | class | sub | swap
create or replace function private.ss_busy(p_user uuid, p_day date, p_period int, p_except uuid[] default '{}')
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select 'leave' from public.ss_leaves l where l.user_id = p_user and l.status = 'active' and p_day between l.from_date and l.to_date limit 1),
    (select 'class' from public.tt_slots s join public.tt_teachers n on n.year = s.year and n.term = s.term and n.name = s.teacher and n.confirmed and n.user_id = p_user
      cross join private.ss_term() c
      where s.year = c.y and s.term = c.t and s.kind = 'class' and s.day = extract(isodow from p_day)::int and s.period = p_period
        and not exists (select 1 from public.ss_subs x where x.kind = 'swap' and x.status = 'assigned' and x.sub_user = p_user
          and x.swap_day = p_day and x.swap_period = s.period and x.swap_grade = s.grade and x.swap_room = s.room and not (x.id = any (p_except)))
      limit 1),
    (select 'sub' from public.ss_subs x where x.sub_user = p_user and x.day = p_day and x.period = p_period and x.status = 'assigned'
      and not (x.id = any (p_except)) limit 1),
    (select 'swap' from public.ss_subs x where x.orig_user = p_user and x.kind = 'swap' and x.status = 'assigned'
      and x.swap_day = p_day and x.swap_period = p_period and not (x.id = any (p_except)) limit 1),
    '') $$;
revoke all on function private.ss_busy(uuid, date, int, uuid[]) from public, anon, authenticated;

-- the owner's order for สอนแทน: free → same กลุ่มสาระ → not over max_run in a row → fewer periods that day → shorter run → fewer covers → name
create or replace function private.ss_rank2(p_id uuid)
returns table(user_id uuid, name text, dept text, same_dept boolean, busy text, periods_today int, run_if int, subs_term int, has_tt boolean, duty text)
language sql stable security definer set search_path = '' as $$
  with it as (select * from public.ss_subs where id = p_id),
  c as (select * from private.ss_term()),
  mx as (select max_run from public.ss_settings where id = 1),
  od as (select pp.dept from it join public.ss_people pp on pp.user_id = it.orig_user),
  ttp as (select distinct n.user_id from public.tt_teachers n, c where n.year = c.y and n.term = c.t and n.confirmed and n.user_id is not null),
  ppl as (select user_id from ttp union select sp.user_id from public.ss_people sp where sp.dept is not null),
  r as (
    select u.user_id, coalesce(pr.name, pr.email) name, sp.dept,
      coalesce(sp.dept is not null and sp.dept = (select dept from od), false) same_dept,
      private.ss_busy(u.user_id, it.day, it.period, array[it.id]) busy,
      private.ss_day_periods(u.user_id, it.day, array[it.id]) dp,
      it.period ip,
      (select count(*) from public.ss_subs x where x.sub_user = u.user_id and x.status = 'assigned' and x.id <> it.id)::int subs_term,
      exists (select 1 from ttp where ttp.user_id = u.user_id) has_tt,
      (select string_agg(distinct d.label, ', ') from public.tt_duties d join public.tt_teachers n on n.year = d.year and n.term = d.term and n.name = d.teacher and n.confirmed and n.user_id = u.user_id
         where d.year = c.y and d.term = c.t and d.day = extract(isodow from it.day)::int and d.period = it.period) duty
    from ppl u cross join it cross join c
    join public.profiles pr on pr.id = u.user_id and pr.role not in ('pending', 'parent', 'security')
    left join public.ss_people sp on sp.user_id = u.user_id
    where u.user_id <> it.orig_user)
  select r.user_id, r.name, r.dept, r.same_dept, r.busy, cardinality(r.dp), private.ss_run(r.dp || r.ip), r.subs_term, r.has_tt, r.duty
  from r
  order by (r.busy = '') desc, r.same_dept desc, (private.ss_run(r.dp || r.ip) > (select max_run from mx)) asc,
    cardinality(r.dp), private.ss_run(r.dp || r.ip), r.subs_term, r.name $$;
revoke all on function private.ss_rank2(uuid) from public, anon, authenticated;

-- every แลกคาบ option: B teaches the same class on another weekday of the same week (not in the leave, not past),
-- B free at the item's period, the leave teacher free at B's period, B's slot not already taken by another swap
create or replace function private.ss_swap_options(p_id uuid)
returns table(user_id uuid, name text, dept text, subject text, swap_day date, swap_period int, grade int, room int, starts text, ends text)
language sql stable security definer set search_path = '' as $$
  with it as (select x.*, l.from_date, l.to_date from public.ss_subs x join public.ss_leaves l on l.id = x.leave_id where x.id = p_id),
  c as (select * from private.ss_term()),
  wk as (select (it.day - (extract(isodow from it.day)::int - 1))::date w from it),
  o as (
    select distinct n.user_id, s.subject, (wk.w + s.day - 1) d2, s.period p2, s.grade, s.room
    from it cross join c cross join wk
    join public.tt_slots s on s.year = c.y and s.term = c.t and s.kind = 'class' and s.grade = it.grade and s.room = it.room and s.day between 1 and 5
    join public.tt_teachers n on n.year = s.year and n.term = s.term and n.name = s.teacher and n.confirmed and n.user_id is not null and n.user_id <> it.orig_user
    where (wk.w + s.day - 1) >= (now() at time zone 'Asia/Bangkok')::date
      and (wk.w + s.day - 1) not between it.from_date and it.to_date)
  select o.user_id, coalesce(pr.name, pr.email), sp.dept, o.subject, o.d2, o.p2, o.grade, o.room, to_char(tp.starts, 'HH24:MI'), to_char(tp.ends, 'HH24:MI')
  from o cross join it cross join c
  join public.profiles pr on pr.id = o.user_id and pr.role not in ('pending', 'parent', 'security')
  left join public.ss_people sp on sp.user_id = o.user_id
  left join public.tt_periods tp on tp.year = c.y and tp.term = c.t and tp.period = o.p2
  where private.ss_busy(o.user_id, it.day, it.period, array[it.id]) = ''
    and private.ss_busy(it.orig_user, o.d2, o.p2, array[it.id]) = ''
    and not exists (select 1 from public.ss_subs x where x.kind = 'swap' and x.status = 'assigned' and x.id <> it.id
      and x.sub_user = o.user_id and x.swap_day = o.d2 and x.swap_period = o.p2)
  order by o.d2, o.p2, 2 $$;
revoke all on function private.ss_swap_options(uuid) from public, anon, authenticated;

-- why nobody fits: counts only
create or replace function private.ss_reasons(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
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
  from k $$;
revoke all on function private.ss_reasons(uuid) from public, anon, authenticated;
