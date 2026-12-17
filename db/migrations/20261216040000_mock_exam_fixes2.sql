-- ศูนย์สอบจำลอง fixes, second AI team review (16 Dec 2026, .ai/1797387065385; owner: "แก้ทั้งหมดเลย").
-- 1 publish needs a full score (database, not only the page)
-- 2 a score only for a student marked มา
-- 4 the results notice goes to each attended student once (mx_regs.notified_at), also when marked มา after publishing
-- 5 two managers: each row carries the values the page loaded (was_att / was_score); a row changed since then is refused
-- 6 a published round cannot move to a future date; a grade with active registrations cannot be removed
-- low: at most 3 cancel + register again per student per round; separate message for a bad attended value

alter table public.mx_regs add column if not exists notified_at timestamptz;
update public.mx_regs g set notified_at = r.notified_at from public.mx_rounds r
 where r.id = g.round_id and r.notified_at is not null and g.attended and g.notified_at is null;

create or replace function public.mx_results_save(p_round uuid, p_rows jsonb, p_publish boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; v_round public.mx_rounds; v_score numeric; v_att boolean; v_n int := 0; v_users uuid[]; v_cur public.mx_regs;
begin
  if not private.mx_manager() then raise exception 'เฉพาะผู้ดูแลศูนย์สอบจำลอง' using errcode = '42501'; end if;
  select * into v_round from public.mx_rounds where id = p_round for update;
  if not found then raise exception 'ไม่พบรอบสอบนี้' using errcode = '22023'; end if;
  if coalesce(p_publish, false) and v_round.exam_date > private.mx_today() then
    raise exception 'ประกาศผลได้ตั้งแต่วันสอบ' using errcode = '22023'; end if;
  if coalesce(p_publish, false) and v_round.full_score is null then
    raise exception 'ตั้งคะแนนเต็มของรอบนี้ก่อนประกาศผล' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_rows, '[]')) <> 'array' or jsonb_array_length(coalesce(p_rows, '[]')) > 300 then
    raise exception 'ข้อมูลผลสอบไม่ถูกต้อง' using errcode = '22023'; end if;
  for r in select e from jsonb_array_elements(coalesce(p_rows, '[]')) e loop
    begin v_att := (r.e->>'attended')::boolean;
    exception when others then raise exception 'ค่ามาสอบไม่ถูกต้อง' using errcode = '22023'; end;
    begin v_score := nullif(r.e->>'score', '')::numeric;
    exception when others then raise exception 'คะแนนต้องเป็นตัวเลข' using errcode = '22023'; end;
    if v_score is not null and v_att is not true then raise exception 'ใส่คะแนนได้เฉพาะนักเรียนที่บันทึกว่ามาสอบ' using errcode = '22023'; end if;
    if v_score is not null and v_round.full_score is null then raise exception 'ตั้งคะแนนเต็มของรอบนี้ก่อนบันทึกคะแนน' using errcode = '22023'; end if;
    if v_score is not null and (v_score < 0 or v_score > v_round.full_score) then
      raise exception 'คะแนนต้องอยู่ระหว่าง 0 ถึง %', v_round.full_score using errcode = '22023'; end if;
    select * into v_cur from public.mx_regs where id = private.as_uuid(r.e->>'id') and round_id = p_round and status <> 'cancelled' for update;
    if not found then continue; end if;
    -- another manager saved this row after the page loaded it
    if r.e ? 'was_att' and ((v_cur.attended is distinct from (r.e->>'was_att')::boolean)
        or (v_cur.score is distinct from nullif(r.e->>'was_score', '')::numeric)) then
      raise exception 'ผลของ % ถูกแก้โดยผู้ดูแลคนอื่นหลังจากเปิดหน้านี้ โหลดหน้าใหม่แล้วบันทึกอีกครั้ง', coalesce(v_cur.name, v_cur.student_id) using errcode = 'PT409';
    end if;
    update public.mx_regs set attended = v_att, score = v_score where id = v_cur.id;
    v_n := v_n + 1;
  end loop;
  update public.mx_rounds set results_at = case when coalesce(p_publish, false) then coalesce(results_at, now()) else null end,
    notified_at = case when coalesce(p_publish, false) then coalesce(notified_at, now()) else notified_at end, updated_at = now()
  where id = p_round;
  perform private.acad_log('mx', case when coalesce(p_publish, false) then 'บันทึกและประกาศผล' else 'บันทึกผลสอบ' end,
    v_round.subject || ' · ' || private.acad_d(v_round.exam_date) || ' · ' || v_n || ' คน', p_round::text);
  if coalesce(p_publish, false) then   -- each attended student once, also those marked มา later
    with t as (update public.mx_regs g set notified_at = now()
                where g.round_id = p_round and g.status <> 'cancelled' and g.attended and g.notified_at is null returning g.student_id)
    select array_agg(distinct pl.user_id) into v_users from t join public.parent_links pl on pl.student_id = t.student_id;
    if cardinality(v_users) > 0 then
      perform private.push_notify(v_users, 'ศูนย์สอบจำลอง: ประกาศผล ' || v_round.subject,
        'ผลสอบรอบ ' || private.acad_d(v_round.exam_date) || ' ออกแล้ว ดูคะแนนและเกียรติบัตรได้ที่ TK-Academic', '#/academic', 'mx');
    end if;
  end if;
  return jsonb_build_object('ok', true, 'saved', v_n);
end $$;

-- round edits: published round not moved to the future; a grade with active registrations stays
do $$
declare v_src text; v_new text;
begin
  select prosrc into v_src from pg_proc where proname = 'mx_round_save' and pronamespace = 'public'::regnamespace;
  v_new := replace(v_src, $a$  v_new := not exists (select 1 from public.mx_rounds where id = v_id);$a$,
$a$  if exists (select 1 from public.mx_rounds where id = v_id and results_at is not null) and v_date > private.mx_today() then
    raise exception 'รอบนี้ประกาศผลแล้ว ย้ายวันสอบไปวันข้างหน้าไม่ได้ (ถอนประกาศผลก่อน)' using errcode = '22023'; end if;
  if exists (select 1 from public.mx_regs where round_id = v_id and status <> 'cancelled' and not (grade = any (v_grades))) then
    raise exception 'มีผู้สมัครในระดับชั้นที่เอาออก เอาระดับนั้นออกไม่ได้' using errcode = '22023'; end if;
  v_new := not exists (select 1 from public.mx_rounds where id = v_id);$a$);
  if v_new = v_src then raise exception 'mx_round_save patch point not found'; end if;
  execute 'create or replace function public.mx_round_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '''' as $f$' || v_new || '$f$';

  select prosrc into v_src from pg_proc where proname = 'mx_register' and pronamespace = 'public'::regnamespace;
  v_new := replace(v_src, $a$  select count(*) into v_taken from public.mx_regs where round_id = p_round and status <> 'cancelled';$a$,
$a$  if (select count(*) from public.mx_regs where round_id = p_round and student_id = s.id and status = 'cancelled') >= 3 then
    raise exception 'ยกเลิกแล้วสมัครใหม่ได้ไม่เกิน 3 ครั้งต่อรอบ' using errcode = '22023'; end if;
  select count(*) into v_taken from public.mx_regs where round_id = p_round and status <> 'cancelled';$a$);
  if v_new = v_src then raise exception 'mx_register patch point not found'; end if;
  execute 'create or replace function public.mx_register(p_round uuid, p_student text) returns jsonb language plpgsql security definer set search_path = '''' as $f$' || v_new || '$f$';
end $$;

revoke all on function public.mx_round_save(jsonb), public.mx_register(uuid, text), public.mx_results_save(uuid, jsonb, boolean) from public, anon;
grant execute on function public.mx_round_save(jsonb), public.mx_register(uuid, text), public.mx_results_save(uuid, jsonb, boolean) to authenticated;
