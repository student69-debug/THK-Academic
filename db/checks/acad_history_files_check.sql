-- security section 96b: lesson-plan files attached / deleted are logged in acad_history.
-- Run in the SQL Editor AFTER db/migrations/20261212170000_acad_history_files.sql. Ends with an error on purpose
-- ("ROLLED BACK" + PASS / FAIL lines): nothing is saved. Prints no names.
do $$
declare r text := ''; u uuid; pid uuid := gen_random_uuid(); c int;
begin
  select id into u from public.profiles where role = 'teacher' and id not in (select user_id from public.lp_plans) limit 1;
  insert into public.lp_plans (id, user_id, name, term, kind, status, files)
  values (pid, u, 'ทดสอบ', '2/2569', 'plan', 'draft',
          jsonb_build_array(jsonb_build_object('path', pid || '/a.pdf', 'name', 'a.pdf', 'size', 1), jsonb_build_object('path', pid || '/b.pdf', 'name', 'b.pdf', 'size', 1)));
  select count(*) into c from public.acad_history where ref = pid::text and action = 'แนบไฟล์' and detail like '%a.pdf, b.pdf%';
  r := r || case when c = 1 then 'PASS' else 'FAIL' end || ' first files logged as แนบไฟล์' || E'\n';
  update public.lp_plans set files = jsonb_build_array(jsonb_build_object('path', pid || '/b.pdf', 'name', 'b.pdf', 'size', 1),
                                                       jsonb_build_object('path', pid || '/c.pdf', 'name', 'c.pdf', 'size', 1)) where id = pid;
  select count(*) into c from public.acad_history where ref = pid::text and action = 'ลบไฟล์' and detail like '%a.pdf' and detail not like '%b.pdf%';
  r := r || case when c = 1 then 'PASS' else 'FAIL' end || ' removed file logged as ลบไฟล์ (only a.pdf)' || E'\n';
  select count(*) into c from public.acad_history where ref = pid::text and action = 'แนบไฟล์' and detail like '%c.pdf' and detail not like '%b.pdf%';
  r := r || case when c = 1 then 'PASS' else 'FAIL' end || ' new file logged as แนบไฟล์ (only c.pdf)' || E'\n';
  update public.lp_plans set note = 'x' where id = pid;
  select count(*) into c from public.acad_history where ref = pid::text;
  r := r || case when c = 3 then 'PASS' else 'FAIL' end || ' note change adds no line (' || c || ')' || E'\n';
  raise exception 'ROLLED BACK%', E'\n' || r;
end $$;
