-- แบบบันทึกผลการตรวจสอบแผนการจัดการเรียนรู้ (เอกสารหมายเลข 3, ฉบับปรับปรุง 27 ต.ค. 2569) — owner, 22 Dec 2026.
-- A teacher sends ONE subject per term; what the system cannot pull (รายวิชา, รหัสวิชา, ตำแหน่ง, วิทยฐานะ) the teacher types (lp_plans.info).
-- The checker answers 21 items มี / ไม่มี (+ optional note each, 9.3 = the teaching model); the DATABASE counts: >= 17 มี = passed
-- (นำไปใช้สอนได้), else returned with the topics to improve. Only kind 'plan'; บันทึกหลังแผน keeps lp_check.
alter table public.lp_plans add column if not exists info jsonb, add column if not exists review jsonb;
alter table public.lp_plans drop constraint if exists lp_plans_info_check, drop constraint if exists lp_plans_review_check;
alter table public.lp_plans add constraint lp_plans_info_check check (info is null or (jsonb_typeof(info) = 'object' and length(info::text) <= 2000)),
  add constraint lp_plans_review_check check (review is null or (jsonb_typeof(review) = 'object' and length(review::text) <= 30000));

create or replace function private.lp_items() returns text[] language sql immutable set search_path = '' as $f$
  select array['1.1','1.2','2.1','2.2','3.1','3.2','3.3','4','5','6','7.1','7.2','8','9.1','9.2','9.3','10.1','10.2','11.1','11.2','11.3']::text[] $f$;
revoke all on function private.lp_items() from public, anon, authenticated;

-- lp_save: + p.info (plan only, while draft / returned); lp_send: plan needs the four fields; lp_check: refuses plans (form only)
do $do$
declare s text; o text;
begin
  select prosrc into s from pg_proc where oid = 'public.lp_save(jsonb)'::regprocedure; o := s;
  s := replace(s, 'v_list jsonb;', 'v_list jsonb; v_info jsonb;');
  s := replace(s, 'if p ? ''files'' or p ? ''note'' or p ? ''add'' or p ? ''remove'' then', 'if p ? ''files'' or p ? ''note'' or p ? ''add'' or p ? ''remove'' or p ? ''info'' then');
  s := regexp_replace(s, '(\n\s*if p \? ''note'' then)', E'\n    if p ? ''info'' then\n      if r.kind <> ''plan'' then raise exception ''ข้อมูลรายวิชาใช้กับแผนการสอนเท่านั้น'' using errcode = ''22023''; end if;\n      if jsonb_typeof(p->''info'') <> ''object'' then raise exception ''ข้อมูลรายวิชาไม่ถูกต้อง'' using errcode = ''22023''; end if;\n      v_info := jsonb_strip_nulls(jsonb_build_object(''subject'', nullif(btrim(coalesce(p->''info''->>''subject'', '''')), ''''), ''code'', nullif(btrim(coalesce(p->''info''->>''code'', '''')), ''''),\n        ''position'', nullif(btrim(coalesce(p->''info''->>''position'', '''')), ''''), ''rank'', nullif(btrim(coalesce(p->''info''->>''rank'', '''')), '''')));\n      if length(coalesce(v_info->>''subject'', '''')) > 150 or length(coalesce(v_info->>''code'', '''')) > 30 or length(coalesce(v_info->>''position'', '''')) > 80 or length(coalesce(v_info->>''rank'', '''')) > 60 then\n        raise exception ''ข้อมูลรายวิชายาวเกินกำหนด'' using errcode = ''22023''; end if;\n      update public.lp_plans set info = v_info, updated_at = now() where id = r.id;\n    end if;\\1');
  if s = o or s !~ 'v_info jsonb;' or s !~ 'p \? ''info'' then' or s !~ 'set info = v_info' then raise exception 'lp_save patch failed'; end if;
  execute format('create or replace function public.lp_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '''' as $body$%s$body$', s);

  select prosrc into s from pg_proc where oid = 'public.lp_send(uuid)'::regprocedure; o := s;
  s := regexp_replace(s, '(raise exception ''แนบไฟล์ PDF ก่อนส่ง'' using errcode = ''22023''; end if;)', E'\\1\n  if r.kind = ''plan'' and (coalesce(r.info->>''subject'', '''') = '''' or coalesce(r.info->>''code'', '''') = '''' or coalesce(r.info->>''position'', '''') = '''' or coalesce(r.info->>''rank'', '''') = '''') then\n    raise exception ''กรอกรายวิชา รหัสวิชา ตำแหน่ง และวิทยฐานะก่อนส่ง'' using errcode = ''22023''; end if;');
  if s = o then raise exception 'lp_send patch failed'; end if;
  execute format('create or replace function public.lp_send(p_id uuid) returns jsonb language plpgsql security definer set search_path = '''' as $body$%s$body$', s);

  select prosrc into s from pg_proc where oid = 'public.lp_check(uuid,boolean,text)'::regprocedure; o := s;
  s := regexp_replace(s, '(raise exception ''เอกสารนี้ตรวจไปแล้ว'' using errcode = ''PT409''; end if;)', E'\\1\n  if r.kind = ''plan'' then raise exception ''แผนการสอนตรวจด้วยแบบบันทึกผลการตรวจสอบ 21 ข้อ (โหลดหน้าใหม่)'' using errcode = ''22023''; end if;');
  if s = o then raise exception 'lp_check patch failed'; end if;
  execute format('create or replace function public.lp_check(p_id uuid, p_ok boolean, p_note text) returns jsonb language plpgsql security definer set search_path = '''' as $body$%s$body$', s);
end $do$;
revoke all on function public.lp_save(jsonb), public.lp_send(uuid), public.lp_check(uuid, boolean, text) from public, anon;
grant execute on function public.lp_save(jsonb), public.lp_send(uuid), public.lp_check(uuid, boolean, text) to authenticated;

create or replace function public.lp_review(p_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $f$
declare r public.lp_plans; v_name text; k text; v_items jsonb := '{}'; v_notes jsonb := '{}'; v_yes int := 0; v_ok boolean;
  v_style text := nullif(btrim(coalesce(p->>'style', '')), ''); v_improve text := nullif(btrim(coalesce(p->>'improve', '')), ''); v_n text; v_total int := cardinality(private.lp_items());
begin
  select * into r from public.lp_plans where id = p_id for update;
  if not found then raise exception 'ไม่พบเอกสารนี้' using errcode = '42501'; end if;
  if r.user_id = auth.uid() or not (auth.uid() = any(private.lp_route(r.dept, r.user_id)) or private.acad_admin()) then
    raise exception 'คุณไม่ได้เป็นผู้ตรวจเอกสารนี้' using errcode = '42501'; end if;
  if r.kind <> 'plan' then raise exception 'แบบบันทึกผลใช้กับแผนการสอนเท่านั้น' using errcode = '22023'; end if;
  if r.status <> 'sent' then raise exception 'เอกสารนี้ตรวจไปแล้ว' using errcode = 'PT409'; end if;
  if p is null or jsonb_typeof(p) <> 'object' or jsonb_typeof(p->'items') is distinct from 'object' then raise exception 'แบบบันทึกผลไม่ถูกต้อง' using errcode = '22023'; end if;
  foreach k in array private.lp_items() loop
    if jsonb_typeof(p->'items'->k) is distinct from 'boolean' then raise exception 'ยังไม่ได้บันทึกผลข้อ %', k using errcode = '22023'; end if;
    v_items := v_items || jsonb_build_object(k, (p->'items'->>k)::boolean);
    if (p->'items'->>k)::boolean then v_yes := v_yes + 1; end if;
    if jsonb_typeof(p->'notes') = 'object' then
      v_n := nullif(btrim(coalesce(p->'notes'->>k, '')), '');
      if length(v_n) > 500 then raise exception 'ข้อเสนอแนะข้อ % ยาวเกิน 500 ตัวอักษร', k using errcode = '22023'; end if;
      if v_n is not null then v_notes := v_notes || jsonb_build_object(k, v_n); end if;
    end if;
  end loop;
  if length(v_style) > 300 then raise exception 'รูปแบบการสอนยาวเกิน 300 ตัวอักษร' using errcode = '22023'; end if;
  if length(v_improve) > 1000 then raise exception 'หัวข้อที่เห็นควรปรับปรุงยาวเกิน 1000 ตัวอักษร' using errcode = '22023'; end if;
  v_ok := v_yes >= 17;   -- the form: นำไปใช้สอนได้ = ร้อยละ 80 ขึ้นไป หรือ 17 ข้อขึ้นไป
  if not v_ok and length(coalesce(v_improve, '')) < 3 then raise exception 'ระบุหัวข้อที่เห็นควรปรับปรุง' using errcode = '22023'; end if;
  select coalesce(pr.name, pr.email) into v_name from public.profiles pr where pr.id = auth.uid();
  update public.lp_plans set status = case when v_ok then 'passed' else 'returned' end, checked_by = auth.uid(), checked_name = v_name, checked_at = now(),
    check_note = v_improve,
    review = jsonb_build_object('items', v_items, 'notes', v_notes, 'style', v_style, 'improve', v_improve, 'yes', v_yes, 'total', v_total, 'ok', v_ok, 'by', v_name, 'at', now()),
    log = private.lp_log(log, case when v_ok then 'pass' else 'return' end, 'มี ' || v_yes || '/' || v_total || ' ข้อ' || coalesce(' · ' || v_improve, '')), updated_at = now()
   where id = p_id;
  perform private.push_notify(array[r.user_id], 'แผนการสอน: ' || case when v_ok then 'นำไปใช้สอนได้' else 'เห็นควรปรับปรุง' end,
    'ภาค ' || r.term || ' · มี ' || v_yes || '/' || v_total || ' ข้อ' || case when v_ok then '' else ' · ดูหัวข้อที่ต้องปรับแล้วส่งใหม่' end, '#/lp', 'lp-checked');
  return jsonb_build_object('ok', true, 'passed', v_ok, 'yes', v_yes, 'total', v_total);
end $f$;
revoke all on function public.lp_review(uuid, jsonb) from public, anon;
grant execute on function public.lp_review(uuid, jsonb) to authenticated;
