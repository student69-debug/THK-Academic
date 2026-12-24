-- owner, 24 Dec 2026: the school's form "สรุปผลการตรวจรายงานวิจัยในชั้นเรียนรายบุคคล" needs the head of the กลุ่มสาระ (ss_heads, set in จัดสอนแทน) and, for a judge, the item scores of the works they scored themselves
do $do$
declare d text := replace(pg_get_functiondef('public.rs_overview(text)'::regprocedure), chr(13), ''); n text;
begin
  n := replace(d, '''scores'', case when me.all_ok then',
    '''head'', (select string_agg(hp.name, '' / '' order by hp.name) from public.ss_heads h join public.profiles hp on hp.id = h.user_id where h.dept = x.dept and hp.staff_status = ''active''),
           ''scores'', case when me.all_ok or exists (select 1 from public.rs_scores s where s.work_id = w.id and s.judge_id = me.u) then');
  if n = d then raise exception 'patch'; end if;
  execute n;
end $do$;
