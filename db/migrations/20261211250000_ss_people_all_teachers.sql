-- จัดสอนแทน: list every teacher, not only timetable-matched ones (owner chose "ก", 11 Dec 2026).
-- People = confirmed timetable names (this term) + anyone with a กลุ่มสาระ in ss_people + arrangers.
-- Teachers without a matched timetable carry tt = false: they can be picked by hand, but ss_auto never picks them
-- (ss_busy cannot see their classes, so they would always look free).

drop function if exists private.ss_rank(uuid);
create function private.ss_rank(p_id uuid)
returns table(user_id uuid, name text, dept text, busy text, daily integer, total integer, same_dept boolean, score integer, tt boolean)
language sql stable security definer set search_path = '' as $$
  with it as (select * from public.ss_subs where id = p_id),
  c as (select * from private.ss_term()),
  od as (select pp.dept from it join public.ss_people pp on pp.user_id = it.orig_user),
  ttp as (select distinct n.user_id from public.tt_teachers n, c where n.year = c.y and n.term = c.t and n.confirmed and n.user_id is not null),
  ppl as (select user_id from ttp union select sp.user_id from public.ss_people sp where sp.dept is not null),
  r as (
    select u.user_id, pr.name, sp.dept,
      private.ss_busy(u.user_id, it.day, it.period, array[it.id]) busy,
      (select count(*) from public.tt_slots s join public.tt_teachers n on n.year = s.year and n.term = s.term and n.name = s.teacher and n.confirmed and n.user_id = u.user_id
         where s.year = c.y and s.term = c.t and s.kind = 'class' and s.day = extract(isodow from it.day)::int)::int daily,
      (select count(*) from public.ss_subs x where x.sub_user = u.user_id and x.status = 'assigned')::int total,
      coalesce(sp.dept is not null and sp.dept = (select dept from od), false) same_dept,
      exists (select 1 from ttp where ttp.user_id = u.user_id) tt
    from ppl u cross join it cross join c
    join public.profiles pr on pr.id = u.user_id and pr.role not in ('pending', 'parent', 'security')
    left join public.ss_people sp on sp.user_id = u.user_id
    where u.user_id <> it.orig_user)
  select r.user_id, r.name, r.dept, r.busy, r.daily, r.total, r.same_dept,
    least(100, case when r.busy = '' then 60 + greatest(0, 20 - r.daily * 4) + case when r.same_dept then 10 else 0 end + greatest(0, 10 - r.total * 2) else 10 end)::int,
    r.tt
  from r order by (r.busy = '') desc, r.tt desc, 8 desc, r.daily, r.total, r.name
$$;
revoke all on function private.ss_rank(uuid) from public, anon, authenticated;

create or replace function public.ss_people()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.ss_need_arranger();
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(p.name, p.email), 'dept', sp.dept,
      'arranger', exists (select 1 from public.ss_roles r where r.user_id = p.id), 'acad', (p.app_access ->> 'acad_admin') = 'true',
      'tt', exists (select 1 from public.tt_teachers n, private.ss_term() c where n.year = c.y and n.term = c.t and n.confirmed and n.user_id = p.id))
      order by coalesce(p.name, p.email))
    from public.profiles p left join public.ss_people sp on sp.user_id = p.id
    where p.role not in ('pending', 'parent', 'security')
      and (exists (select 1 from public.tt_teachers n, private.ss_term() c where n.year = c.y and n.term = c.t and n.confirmed and n.user_id = p.id)
           or sp.dept is not null
           or exists (select 1 from public.ss_roles r where r.user_id = p.id))), '[]');
end $$;

-- ss_auto: never choose a teacher without a matched timetable (checked in-place patch)
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.ss_auto(date)'::regprocedure);
  n := replace(d, 'from private.ss_rank(it.id) r where r.busy = '''' limit 1', 'from private.ss_rank(it.id) r where r.busy = '''' and r.tt limit 1');
  if n = d then raise exception 'ss_auto: pattern not found'; end if;
  execute n;
end $$;
