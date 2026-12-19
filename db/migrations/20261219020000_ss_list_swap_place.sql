-- ตารางสอนตามวันที่ (owner, 19 Dec 2026): the room (place) of the swapped period, so the leave teacher's taken-back period shows its room
do $mig$
declare s text; n text;
begin
  s := replace(pg_get_functiondef('public.ss_list(date, date)'::regprocedure), chr(13), '');
  n := replace(s, $a$'need_sign', l.subject_kind is not null)$a$, $a$'need_sign', l.subject_kind is not null,
      'swap_place', case when s.kind = 'swap' then (select string_agg(distinct sl.place, ', ') from public.tt_slots sl, private.ss_term() c
        where sl.year = c.y and sl.term = c.t and sl.kind = 'class' and sl.grade = s.swap_grade and sl.room = s.swap_room
          and sl.day = extract(isodow from s.swap_day)::int and sl.period = s.swap_period) end)$a$);
  if n = s then raise exception 'ss_list patch not applied'; end if;
  execute n;
end $mig$;
