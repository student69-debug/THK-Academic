-- บันทึกหลังแผน is checked with the same 21-item form as แผนการสอน (owner, 23 Dec 2026: "ต้องการให้ตรวจบันทึกหลังแผนด้วย 21 ข้อ").
-- lp_review accepts kind post too (a post without info gets the teacher's plan info of that term); lp_check refuses both kinds.
do $do$
declare s text; o text;
begin
  select prosrc into s from pg_proc where oid = 'public.lp_review(uuid,jsonb)'::regprocedure; o := s;
  s := replace(s, 'if r.kind <> ''plan'' then raise exception ''แบบบันทึกผลใช้กับแผนการสอนเท่านั้น'' using errcode = ''22023''; end if;',
    'if r.kind = ''post'' and r.info is null then update public.lp_plans set info = (select p2.info from public.lp_plans p2 where p2.user_id = r.user_id and p2.term = r.term and p2.kind = ''plan'') where id = p_id; end if;');
  if s = o then raise exception 'lp_review patch 1 failed'; end if; o := s;
  s := replace(s, '''แผนการสอน: '' ||', 'private.lp_kind_th(r.kind) || '': '' ||');
  if s = o then raise exception 'lp_review patch 2 failed'; end if;
  execute format('create or replace function public.lp_review(p_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = '''' as $body$%s$body$', s);

  select prosrc into s from pg_proc where oid = 'public.lp_check(uuid,boolean,text)'::regprocedure; o := s;
  s := replace(s, 'if r.kind = ''plan'' then raise exception ''แผนการสอนตรวจด้วยแบบบันทึกผลการตรวจสอบ 21 ข้อ (โหลดหน้าใหม่)''',
    'if r.kind in (''plan'', ''post'') then raise exception ''ตรวจด้วยแบบบันทึกผลการตรวจสอบ 21 ข้อ (โหลดหน้าใหม่)''');
  if s = o then raise exception 'lp_check patch failed'; end if;
  execute format('create or replace function public.lp_check(p_id uuid, p_ok boolean, p_note text) returns jsonb language plpgsql security definer set search_path = '''' as $body$%s$body$', s);
end $do$;
revoke all on function public.lp_review(uuid, jsonb), public.lp_check(uuid, boolean, text) from public, anon;
grant execute on function public.lp_review(uuid, jsonb), public.lp_check(uuid, boolean, text) to authenticated;
