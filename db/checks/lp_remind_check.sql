-- แผนการสอน due reminder check (security section 93). Run in the SQL Editor AFTER 20261212120000_lp_due_remind.sql.
-- Ends with an error on purpose: the message lists PASS / FAIL and everything is rolled back (no real notice is kept).
do $$
declare r text := ''; ok boolean; n int; n2 int; a uuid; today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  ok := not has_function_privilege('authenticated', 'private.lp_remind_due()', 'execute') and not has_function_privilege('anon', 'private.lp_remind_due()', 'execute')
    and (select prosecdef and 'search_path=""' = any(proconfig) from pg_proc where oid = 'private.lp_remind_due()'::regprocedure);
  r := r || case when ok then 'PASS' else 'FAIL' end || ' reminder function definer, search_path, not callable by users' || chr(10);
  ok := (select relrowsecurity from pg_class where oid = 'private.lp_reminded'::regclass) and not has_table_privilege('authenticated', 'private.lp_reminded', 'select');
  r := r || case when ok then 'PASS' else 'FAIL' end || ' private.lp_reminded RLS on, no user rights' || chr(10);
  ok := exists (select 1 from cron.job where jobname = 'lp-remind' and schedule = '0 1 * * *' and active);
  r := r || case when ok then 'PASS' else 'FAIL' end || ' cron lp-remind 08:00 Bangkok' || chr(10);
  -- one teacher already sent: must not be reminded
  select sp.user_id into a from public.ss_people sp join public.profiles p on p.id = sp.user_id where sp.dept is not null and p.role = 'teacher' limit 1;
  insert into public.lp_plans (user_id, name, year, status) values (a, 'ทดสอบ', (select year from public.lp_settings where id = 1), 'sent')
    on conflict (user_id, year) do update set status = 'sent';
  delete from private.lp_reminded where day = today;
  update public.lp_settings set due = today + 2, remind = true where id = 1;
  n := private.lp_remind_due();
  r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' 2 days before: no reminder (only 7 / 3 / 1 / 0)' || chr(10);
  update public.lp_settings set due = today + 3 where id = 1;
  n := private.lp_remind_due();
  r := r || case when n > 0 then 'PASS' else 'FAIL' end || ' 3 days before: ' || n || ' teachers reminded' || chr(10);
  ok := not exists (select 1 from public.notices where user_id = a and tag = 'lp-remind' and at > now() - interval '1 minute');
  r := r || case when ok then 'PASS' else 'FAIL' end || ' a teacher who already sent is not reminded' || chr(10);
  n2 := private.lp_remind_due();
  r := r || case when n2 = 0 then 'PASS' else 'FAIL' end || ' second run the same day sends nothing' || chr(10);
  delete from private.lp_reminded where day = today; update public.lp_settings set remind = false where id = 1;
  n2 := private.lp_remind_due();
  r := r || case when n2 = 0 then 'PASS' else 'FAIL' end || ' switched off: nothing sent' || chr(10);
  raise exception 'ROLLED BACK%', chr(10) || r;
end $$;
