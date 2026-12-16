-- ศูนย์สอบจำลอง fixes from the AI team review (16 Dec 2026, .ai/1797383693584; owner: "ก" = executives ticked as managers may write).
-- 1 delete / seat change lock the round first (a registration under way can no longer vanish or overfill)
-- 2 full score required before any score; cannot be cleared while scores exist
-- 3 publish only from the exam day; the results notice goes out once (notified_at), even after un-publish / publish again
-- 4 executives who are managers (or TK-Academic admins) may write the mx_* tables (readonly_guard exception)

alter table public.mx_rounds add column if not exists notified_at timestamptz;
update public.mx_rounds set notified_at = results_at where results_at is not null and notified_at is null;

create or replace function public.mx_round_delete(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_subject text; v_date date;
begin
  if not private.mx_manager() then raise exception 'เฉพาะผู้ดูแลศูนย์สอบจำลอง' using errcode = '42501'; end if;
  select subject, exam_date into v_subject, v_date from public.mx_rounds where id = p_id for update;   -- waits for a registration under way
  if not found then raise exception 'ไม่พบรอบสอบนี้' using errcode = '22023'; end if;
  if exists (select 1 from public.mx_regs where round_id = p_id and status <> 'cancelled') then
    raise exception 'รอบนี้มีผู้สมัครแล้ว ลบไม่ได้ (ปิดรับสมัครแทน)' using errcode = '22023'; end if;
  delete from public.mx_rounds where id = p_id;
  perform private.acad_log('mx', 'ลบรอบสอบ', v_subject || ' · ' || private.acad_d(v_date), p_id::text);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.mx_round_save(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := coalesce(private.as_uuid(p->>'id'), gen_random_uuid());
  v_subject text := btrim(coalesce(p->>'subject', ''));
  v_title text := btrim(coalesce(p->>'title', ''));
  v_date date; v_s time; v_e time; v_seats int; v_full numeric; v_grades int[];
  v_taken int; v_new boolean;
begin
  if not private.mx_manager() then raise exception 'เฉพาะผู้ดูแลศูนย์สอบจำลอง' using errcode = '42501'; end if;
  if v_subject = '' or length(v_subject) > 30 then raise exception 'ชื่อย่อวิชา 1–30 ตัวอักษร' using errcode = '22023'; end if;
  if v_title = '' or length(v_title) > 150 then raise exception 'ชื่อวิชา 1–150 ตัวอักษร' using errcode = '22023'; end if;
  begin
    v_date := (p->>'exam_date')::date;
    v_s := coalesce(nullif(p->>'start_time', '')::time, '14:20'); v_e := coalesce(nullif(p->>'end_time', '')::time, '16:00');
    v_seats := coalesce(nullif(p->>'seats', '')::int, 40);
    v_full := nullif(p->>'full_score', '')::numeric;
    v_grades := coalesce((select array_agg(distinct x::int order by x::int) from jsonb_array_elements_text(coalesce(p->'grades', '[4,5,6]')) x), '{}');
  exception when others then raise exception 'ข้อมูลรอบสอบไม่ถูกต้อง' using errcode = '22023'; end;
  if v_date is null or v_e <= v_s then raise exception 'วันที่ / เวลาไม่ถูกต้อง' using errcode = '22023'; end if;
  if v_seats not between 1 and 300 then raise exception 'จำนวนที่นั่ง 1–300' using errcode = '22023'; end if;
  if v_full is not null and (v_full <= 0 or v_full > 1000) then raise exception 'คะแนนเต็ม 1–1000' using errcode = '22023'; end if;
  if cardinality(v_grades) = 0 or not (v_grades <@ '{1,2,3,4,5,6}') then raise exception 'เลือกระดับชั้นที่สมัครได้' using errcode = '22023'; end if;
  perform 1 from public.mx_rounds where id = v_id for update;   -- seat count and scores read after a registration under way finishes
  select count(*) into v_taken from public.mx_regs where round_id = v_id and status <> 'cancelled';
  if v_seats < v_taken then raise exception 'มีผู้สมัครแล้ว % คน ลดที่นั่งต่ำกว่านี้ไม่ได้', v_taken using errcode = '22023'; end if;
  if exists (select 1 from public.mx_regs where round_id = v_id and score is not null and (v_full is null or score > v_full)) then
    raise exception 'มีคะแนนที่บันทึกไว้แล้ว คะแนนเต็มต้องไม่ว่างและไม่น้อยกว่าคะแนนที่บันทึก' using errcode = '22023'; end if;
  v_new := not exists (select 1 from public.mx_rounds where id = v_id);
  insert into public.mx_rounds (id, subject, title, exam_date, start_time, end_time, place, seats, grades, open, full_score, note, by_user, by_name)
  values (v_id, v_subject, v_title, v_date, v_s, v_e, coalesce(nullif(left(btrim(coalesce(p->>'place', '')), 100), ''), 'ห้อง 351'),
          v_seats, v_grades, coalesce((p->>'open')::boolean, true), v_full, nullif(left(btrim(coalesce(p->>'note', '')), 1000), ''),
          auth.uid(), private.acad_name(auth.uid()))
  on conflict (id) do update set subject = excluded.subject, title = excluded.title, exam_date = excluded.exam_date,
    start_time = excluded.start_time, end_time = excluded.end_time, place = excluded.place, seats = excluded.seats,
    grades = excluded.grades, open = excluded.open, full_score = excluded.full_score, note = excluded.note, updated_at = now();
  perform private.acad_log('mx', case when v_new then 'เพิ่มรอบสอบ' else 'แก้รอบสอบ' end,
    v_subject || ' · ' || private.acad_d(v_date) || case when coalesce((p->>'open')::boolean, true) then '' else ' · ปิดรับสมัคร' end, v_id::text);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- p_rows: [{id, attended: true|false|null (null = not recorded), score: number|null}]
create or replace function public.mx_results_save(p_round uuid, p_rows jsonb, p_publish boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; v_round public.mx_rounds; v_score numeric; v_att boolean; v_n int := 0; v_notify boolean;
begin
  if not private.mx_manager() then raise exception 'เฉพาะผู้ดูแลศูนย์สอบจำลอง' using errcode = '42501'; end if;
  select * into v_round from public.mx_rounds where id = p_round for update;
  if not found then raise exception 'ไม่พบรอบสอบนี้' using errcode = '22023'; end if;
  if coalesce(p_publish, false) and v_round.exam_date > private.mx_today() then
    raise exception 'ประกาศผลได้ตั้งแต่วันสอบ' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_rows, '[]')) <> 'array' or jsonb_array_length(coalesce(p_rows, '[]')) > 300 then
    raise exception 'ข้อมูลผลสอบไม่ถูกต้อง' using errcode = '22023'; end if;
  for r in select e from jsonb_array_elements(coalesce(p_rows, '[]')) e loop
    begin v_score := nullif(r.e->>'score', '')::numeric; v_att := (r.e->>'attended')::boolean;
    exception when others then raise exception 'คะแนนต้องเป็นตัวเลข' using errcode = '22023'; end;
    if v_score is not null and v_round.full_score is null then raise exception 'ตั้งคะแนนเต็มของรอบนี้ก่อนบันทึกคะแนน' using errcode = '22023'; end if;
    if v_score is not null and (v_score < 0 or v_score > v_round.full_score) then
      raise exception 'คะแนนต้องอยู่ระหว่าง 0 ถึง %', v_round.full_score using errcode = '22023'; end if;
    update public.mx_regs set attended = v_att, score = v_score
    where id = private.as_uuid(r.e->>'id') and round_id = p_round and status <> 'cancelled';
    if found then v_n := v_n + 1; end if;
  end loop;
  v_notify := coalesce(p_publish, false) and v_round.notified_at is null;
  update public.mx_rounds set results_at = case when coalesce(p_publish, false) then coalesce(results_at, now()) else null end,
    notified_at = case when v_notify then now() else notified_at end, updated_at = now()
  where id = p_round;
  perform private.acad_log('mx', case when coalesce(p_publish, false) then 'บันทึกและประกาศผล' else 'บันทึกผลสอบ' end,
    v_round.subject || ' · ' || private.acad_d(v_round.exam_date) || ' · ' || v_n || ' คน', p_round::text);
  if v_notify then   -- once per round, even after un-publish / publish again
    perform private.push_notify(array(select distinct pl.user_id from public.mx_regs g join public.parent_links pl on pl.student_id = g.student_id
        where g.round_id = p_round and g.status <> 'cancelled' and g.attended),
      'ศูนย์สอบจำลอง: ประกาศผล ' || v_round.subject, 'ผลสอบรอบ ' || private.acad_d(v_round.exam_date) || ' ออกแล้ว ดูคะแนนและเกียรติบัตรได้ที่ TK-Academic',
      '#/academic', 'mx');
  end if;
  return jsonb_build_object('ok', true, 'saved', v_n);
end $$;

revoke all on function public.mx_round_save(jsonb), public.mx_round_delete(uuid), public.mx_results_save(uuid, jsonb, boolean) from public, anon;
grant execute on function public.mx_round_save(jsonb), public.mx_round_delete(uuid), public.mx_results_save(uuid, jsonb, boolean) to authenticated;

-- executives who are managers write the mx_* tables (only through the RPCs above; mx_staff only via a TK-Academic admin)
do $$
declare v_src text; v_new text;
begin
  select prosrc into v_src from pg_proc where proname = 'readonly_guard' and pronamespace = 'private'::regnamespace;
  v_new := replace(v_src, $a$or (tg_table_name = 'sv_room_checks' and private.sv_leader())$a$,
    $a$or (tg_table_name = 'sv_room_checks' and private.sv_leader())
              or (tg_table_name in ('mx_rounds', 'mx_regs', 'mx_settings') and private.mx_manager())
              or (tg_table_name = 'mx_staff' and private.acad_admin())$a$);
  if v_new = v_src then raise exception 'readonly_guard patch point not found'; end if;
  execute 'create or replace function private.readonly_guard() returns trigger language plpgsql security definer set search_path to '''' as $f$' || v_new || '$f$';
end $$;
