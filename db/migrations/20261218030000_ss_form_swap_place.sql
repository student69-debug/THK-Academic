-- จัดสอนแทน print (owner, 18 Dec 2026): the room (place) of the swapped period, read from the timetable
do $mig$
declare s text; n text;
begin
  s := replace(pg_get_functiondef('public.ss_form(uuid)'::regprocedure), chr(13), '');
  n := replace(s, $a$'swap_subject', x.swap_subject,$a$, $a$'swap_subject', x.swap_subject,
        'swap_place', (select string_agg(distinct sl.place, ', ') from public.tt_slots sl where sl.year = c.y and sl.term = c.t and sl.kind = 'class'
          and sl.grade = x.swap_grade and sl.room = x.swap_room and sl.day = extract(isodow from x.swap_day)::int and sl.period = x.swap_period),$a$);
  if n = s then raise exception 'patch not applied'; end if;
  execute n;
end $mig$;
