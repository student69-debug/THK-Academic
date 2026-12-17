-- AI team review fixes (17 Dec 2026, owner: "แก้ทั้งหมดเลย")
-- 1. mx_results_save: the page sends the publish state it loaded (p_was_pub); if another manager published / un-published
--    meanwhile the save is refused, so a stale page never un-publishes results by accident. PT409 (never 40001: PostgREST retries 40001 forever).
-- 2. acad_member_apply: add + remove members in ONE transaction (was two calls that could half-succeed).
-- 3. tt_teacher_set_many: confirm several timetable names in one call, one tt_sync at the end (was one call per row).
-- 4. acad_member_auto: the history line also names the account's e-mail, so an admin can check who was added automatically.

drop function if exists public.mx_results_save(uuid, jsonb, boolean);
create function public.mx_results_save(p_round uuid, p_rows jsonb, p_publish boolean, p_was_pub boolean default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; v_round public.mx_rounds; v_score numeric; v_att boolean; v_n int := 0; v_users uuid[]; v_cur public.mx_regs;
begin
  if not private.mx_manager() then raise exception 'เฉพาะผู้ดูแลศูนย์สอบจำลอง' using errcode = '42501'; end if;
  select * into v_round from public.mx_rounds where id = p_round for update;
  if not found then raise exception 'ไม่พบรอบสอบนี้' using errcode = '22023'; end if;
  if p_was_pub is not null and p_was_pub is distinct from (v_round.results_at is not null) then
    raise exception 'ผู้ดูแลคนอื่นเพิ่ง%ของรอบนี้ โหลดหน้าใหม่แล้วบันทึกอีกครั้ง', case when v_round.results_at is null then 'ถอนประกาศผล' else 'ประกาศผล' end using errcode = 'PT409';
  end if;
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
  if coalesce(p_publish, false) then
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
revoke all on function public.mx_results_save(uuid, jsonb, boolean, boolean) from public, anon;
grant execute on function public.mx_results_save(uuid, jsonb, boolean, boolean) to authenticated;

-- members: add and remove together (acad_member_set checks the admin right itself; auth.uid() stays the caller)
create or replace function public.acad_member_apply(p_add uuid[], p_remove uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a int := 0; d int := 0;
begin
  if auth.uid() is null or not coalesce(private.acad_admin(), false) then raise exception 'เฉพาะผู้ดูแล TK-Academic' using errcode = '42501'; end if;
  if coalesce(cardinality(p_add), 0) + coalesce(cardinality(p_remove), 0) = 0 then raise exception 'ไม่มีรายการที่เปลี่ยน' using errcode = '22023'; end if;
  if p_add && p_remove then raise exception 'บัญชีเดียวกันอยู่ทั้งเพิ่มและเอาออก' using errcode = '22023'; end if;
  if coalesce(cardinality(p_add), 0) > 0 then a := (public.acad_member_set(p_add, true)->>'changed')::int; end if;
  if coalesce(cardinality(p_remove), 0) > 0 then d := (public.acad_member_set(p_remove, false)->>'changed')::int; end if;
  return jsonb_build_object('ok', true, 'added', a, 'removed', d);
end $$;
revoke all on function public.acad_member_apply(uuid[], uuid[]) from public, anon;
grant execute on function public.acad_member_apply(uuid[], uuid[]) to authenticated;

-- timetable names: several at once, one tt_sync
create or replace function public.tt_teacher_set_many(p_year integer, p_term integer, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; v_user uuid; v_role text; v_who text; v_me text; v_n int := 0; s int;
begin
  if auth.uid() is null or not coalesce(private.acad_admin(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 300 then raise exception 'เลือก 1–300 ชื่อ' using errcode = '22023'; end if;
  select name into v_me from public.profiles where id = auth.uid();
  for r in select e from jsonb_array_elements(p_rows) e loop
    v_user := private.as_uuid(nullif(r.e->>'user', ''));
    if nullif(r.e->>'user', '') is not null and v_user is null then raise exception 'บัญชีไม่ถูกต้อง' using errcode = '22023'; end if;
    perform 1 from public.tt_teachers where year = p_year and term = p_term and name = r.e->>'name' for update;
    if not found then raise exception 'ไม่พบชื่อ "%" ในตารางสอน', r.e->>'name' using errcode = 'P0002'; end if;
    v_who := null;
    if v_user is not null then
      select role, trim(coalesce(name, '') || ' · ' || coalesce(email, '')) into v_role, v_who from public.profiles where id = v_user;
      if v_role is null or v_role in ('pending', 'parent', 'security') then raise exception 'บัญชีนี้ไม่ใช่บุคลากร' using errcode = '22023'; end if;
    end if;
    update public.tt_teachers set user_id = v_user, confirmed = v_user is not null, by_name = v_me, at = now()
     where year = p_year and term = p_term and name = r.e->>'name';
    insert into public.registry_history (student_id, action, detail)
    values (null, 'ตารางสอน · จับคู่ชื่อครู',
            'ชื่อในตาราง "' || (r.e->>'name') || '" → ' || coalesce(v_who, 'ยังไม่จับคู่') || ' (ภาคเรียน ' || p_term || '/' || p_year || ')');
    v_n := v_n + 1;
  end loop;
  s := private.tt_sync(p_year, p_term);
  return jsonb_build_object('ok', true, 'saved', v_n, 'subjects', s);
end $$;
revoke all on function public.tt_teacher_set_many(integer, integer, jsonb) from public, anon;
grant execute on function public.tt_teacher_set_many(integer, integer, jsonb) to authenticated;

-- history line of an automatic member names the e-mail too
do $m$
declare src text; a text := $x$coalesce(new.name, '') || ' · ลงทะเบียนแล้ว$x$; b text := $x$coalesce(new.name, '') || ' · ' || coalesce(new.email, '') || ' · ลงทะเบียนแล้ว$x$;
begin
  select replace(prosrc, chr(13), '') into src from pg_proc where oid = 'private.acad_member_auto()'::regprocedure;
  if position(a in src) = 0 then raise exception 'acad_member_auto: pattern not found'; end if;
  execute format('create or replace function private.acad_member_auto() returns trigger language plpgsql security definer set search_path = '''' as %L', replace(src, a, b));
end $m$;
