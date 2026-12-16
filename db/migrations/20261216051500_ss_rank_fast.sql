-- จัดสอนแทน: ss_rank2 set-based (16 Dec 2026). The first version called ss_busy / ss_day_periods once per teacher
-- (≈ 2 s for 227 teachers, auto runs it per period). Same rules as private.ss_busy with p_except = the item itself.
create or replace function private.ss_rank2(p_id uuid)
returns table(user_id uuid, name text, dept text, same_dept boolean, busy text, periods_today int, run_if int, subs_term int, has_tt boolean, duty text)
language sql stable security definer set search_path = '' as $$
  with it as (select * from public.ss_subs where id = p_id),
  c as (select * from private.ss_term()),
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
  cnt as (select x.sub_user u, count(*)::int k from public.ss_subs x, it where x.status = 'assigned' and x.sub_user is not null and x.id <> it.id group by x.sub_user),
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
      coalesce(a.ps, '{}') dp, it.period ip, coalesce(cn.k, 0) subs_term,
      exists (select 1 from ttp where ttp.user_id = u.user_id) has_tt, dut.lb duty
    from ppl u cross join it
    join public.profiles pr on pr.id = u.user_id and pr.role not in ('pending', 'parent', 'security')
    left join public.ss_people sp on sp.user_id = u.user_id
    left join allp a on a.u = u.user_id
    left join cnt cn on cn.u = u.user_id
    left join dut on dut.u = u.user_id
    where u.user_id <> it.orig_user)
  select r.user_id, r.name, r.dept, r.same_dept, r.busy, cardinality(r.dp), private.ss_run(r.dp || r.ip), r.subs_term, r.has_tt, r.duty
  from r
  order by (r.busy = '') desc, r.same_dept desc, (private.ss_run(r.dp || r.ip) > (select max_run from mx)) asc,
    cardinality(r.dp), private.ss_run(r.dp || r.ip), r.subs_term, r.name $$;
revoke all on function private.ss_rank2(uuid) from public, anon, authenticated;

create index if not exists tt_slots_day_class on public.tt_slots (year, term, day, period) where kind = 'class';
