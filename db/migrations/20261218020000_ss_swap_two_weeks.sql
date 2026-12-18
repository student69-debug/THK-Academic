-- จัดสอนแทน (owner, 18 Dec 2026): แลกคาบ may also use next week; ใบงาน is an extra tick (sub / swap stay one-of)
do $mig$
declare s text; n text;
begin
  s := replace(pg_get_functiondef('private.ss_swap_options(uuid)'::regprocedure), chr(13), '');
  n := replace(s, 'from it cross join c cross join wk', 'from it cross join c cross join wk cross join generate_series(0, 1) g(g)');
  if n = s then raise exception 'patch 1 not applied'; end if; s := n;
  n := replace(s, '(wk.w + s.day - 1)', '(wk.w + s.day - 1 + 7 * g.g)');
  if n = s then raise exception 'patch 2 not applied'; end if;
  execute n;

  s := replace(pg_get_functiondef('public.ss_leave_save(jsonb)'::regprocedure), chr(13), '');
  n := replace(s, $a$if (select count(distinct x) from unnest(v_ways) x) > 1 then raise exception 'เลือกความประสงค์ได้ 1 แนวทาง' using errcode = '22023'; end if;$a$,
    $a$if (select count(distinct x) from unnest(v_ways) x where x in ('sub', 'swap')) > 1 then raise exception 'เลือกจัดสอนแทน หรือแลกคาบ อย่างใดอย่างหนึ่ง' using errcode = '22023'; end if;$a$);
  if n = s then raise exception 'patch 3 not applied'; end if;
  execute n;
end $mig$;
