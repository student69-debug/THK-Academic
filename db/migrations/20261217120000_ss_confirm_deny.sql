-- ss_confirm_deny (17 Dec 2026, owner: the teacher on leave manages their own form, presses "ยืนยัน" (signs) → head signs → deputy
-- signs = done; substitute / swap teachers still sign and are told whether it was approved; "ไม่อนุมัติ" sends it back to the teacher)
-- 1. ss_leaves.returned_note / returned_by / returned_at = the last "ไม่อนุมัติ" (shown to the teacher until they confirm again)
-- 2. ss_sign: head / deputy may choose 'deny' (reason 3–200) → every signature of the form is cleared, flow back to draft, rev + 1,
--    the teacher and the row teachers are told. Deputy allow / other → the teacher and the row teachers are told "อนุมัติแล้ว".
-- 3. ss_form: the leave's own teacher may arrange / publish (can.arrange), 'own' flag, returned_* in leave.
-- 4. ss_publish clears returned_*; readonly_guard lets the deputy account clear row signatures (ss_subs) when denying.
alter table public.ss_leaves add column if not exists returned_note text, add column if not exists returned_by text, add column if not exists returned_at timestamptz;

create or replace function public.ss_sign(p_leave uuid, p_role text, p_item uuid, p_decision text, p_note text, p_path text, p_rev integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.ss_leaves; v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_done boolean; v_me uuid := auth.uid(); v_rows uuid[]; v_who text;
begin
  if v_me is null or not coalesce(private.is_staff(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into l from public.ss_leaves where id = p_leave for update;
  if not found then raise exception 'ไม่พบแบบฟอร์มนี้' using errcode = 'P0002'; end if;
  if p_rev is null or p_rev <> l.rev then raise exception 'แบบฟอร์มมีการแก้ไขหลังจากที่เปิดหน้านี้ โหลดหน้าใหม่แล้วตรวจอีกครั้งก่อนลงชื่อ' using errcode = 'PT409'; end if;
  if p_role not in ('row', 'requester', 'head', 'deputy') or not private.ss_sign_turn(p_leave, p_role, p_item, v_me) then
    raise exception 'ยังไม่ถึงลำดับลงชื่อของคุณ หรือคุณไม่ใช่ผู้ลงชื่อช่องนี้' using errcode = '42501'; end if;
  v_rows := array(select distinct x.sub_user from public.ss_subs x where x.leave_id = p_leave and x.status = 'assigned' and x.sub_user is not null);
  -- ไม่อนุมัติ: back to the teacher, no signature file needed
  if p_role in ('head', 'deputy') and p_decision = 'deny' then
    if v_note is null or length(v_note) < 3 or length(v_note) > 200 then raise exception 'ระบุเหตุผลที่ไม่อนุมัติ 3–200 ตัวอักษร' using errcode = '22023'; end if;
    select coalesce(name, email) into v_who from public.profiles where id = v_me;
    delete from public.ss_signs where leave_id = p_leave;
    update public.ss_subs set sign_path = null, signed_at = null where leave_id = p_leave and signed_at is not null;
    update public.ss_leaves set flow = 'draft', rev = rev + 1, returned_note = v_note, returned_at = now(),
           returned_by = coalesce(v_who, '') || ' (' || case when p_role = 'head' then 'หัวหน้ากลุ่มสาระ' else 'รองผู้อำนวยการ' end || ')'
     where id = p_leave;
    perform private.push_notify(array[l.user_id], 'จัดสอนแทน: ไม่อนุมัติ · ส่งกลับให้แก้ไข', left('เหตุผล: ' || v_note, 300), '#/sub/leave/' || p_leave, 'sub-denied');
    if cardinality(v_rows) > 0 then
      perform private.push_notify(v_rows, 'จัดสอนแทน: แบบจัดสอนแทนที่คุณรับคาบไม่อนุมัติ', 'ครูผู้ลาจะแก้ไขแล้วส่งใหม่ · แตะเพื่อดู', '#/sub', 'sub-denied');
    end if;
    return jsonb_build_object('ok', true, 'flow', 'draft');
  end if;
  if p_path is null or p_path !~ ('^' || p_leave || '/' || case when p_role = 'row' then p_item::text else p_role end || '-[a-z0-9]{6,20}\.jpg$')
     or not private.acad_file_owned('ss-signs', p_path, v_me) then
    raise exception 'ไฟล์ลายมือชื่อไม่ถูกต้อง วาดลายมือชื่อแล้วกดบันทึกใหม่' using errcode = '22023'; end if;
  if p_role in ('head', 'deputy') then
    if p_decision is null or p_decision not in ('allow', 'other') then raise exception 'เลือกความเห็น' using errcode = '22023'; end if;
    if p_decision = 'other' and (v_note is null or length(v_note) < 3) then raise exception 'ระบุความเห็นอื่น 3–200 ตัวอักษร' using errcode = '22023'; end if;
    if length(coalesce(v_note, '')) > 200 then raise exception 'ระบุความเห็นอื่น 3–200 ตัวอักษร' using errcode = '22023'; end if;
  end if;
  if p_role = 'row' then
    update public.ss_subs set sign_path = p_path, signed_at = now() where id = p_item;
  else
    insert into public.ss_signs (leave_id, role, user_id, decision, note, sign_path)
    values (p_leave, p_role, v_me, case when p_role in ('head', 'deputy') then p_decision end, case when p_decision = 'other' then v_note end, p_path);
  end if;
  if p_role = 'requester' then
    perform private.push_notify(private.ss_heads_of(p_leave), 'จัดสอนแทน: แบบฟอร์มรอหัวหน้ากลุ่มสาระลงนาม', 'แตะเพื่อดูแบบจัดสอนแทน', '#/sub/form/' || p_leave, 'sub-sign');
  elsif p_role = 'head' then
    perform private.push_notify(array(select deputy_user from public.ss_settings where id = 1 and deputy_user is not null),
      'จัดสอนแทน: แบบฟอร์มรอรองผู้อำนวยการอนุญาต', 'แตะเพื่อดูแบบจัดสอนแทน', '#/sub/form/' || p_leave, 'sub-sign');
  elsif p_role = 'deputy' then
    perform private.push_notify(array(select distinct u from unnest(array[l.user_id] || v_rows) u where u is not null),
      'จัดสอนแทน: อนุมัติแล้ว', 'รองผู้อำนวยการอนุญาตแบบจัดสอนแทน / แลกคาบแล้ว · แตะเพื่อดู', '#/sub/form/' || p_leave, 'sub-approved');
  end if;
  v_done := exists (select 1 from public.ss_signs where leave_id = p_leave and role = 'requester')
    and exists (select 1 from public.ss_signs where leave_id = p_leave and role = 'head')
    and exists (select 1 from public.ss_signs where leave_id = p_leave and role = 'deputy')
    and not exists (select 1 from public.ss_subs where leave_id = p_leave and status = 'waiting')
    and not exists (select 1 from public.ss_subs where leave_id = p_leave and status = 'assigned' and signed_at is null);
  if v_done then
    update public.ss_leaves set flow = 'signed' where id = p_leave;
    if l.by_user is not null and l.by_user <> l.user_id then
      perform private.push_notify(array[l.by_user], 'จัดสอนแทน: แบบฟอร์มลงนามครบแล้ว', 'พิมพ์ได้ · แตะเพื่อดู', '#/sub/form/' || p_leave, 'sub-signed');
    end if;
  end if;
  return jsonb_build_object('ok', true, 'flow', case when v_done then 'signed' else l.flow end);
end $$;
revoke all on function public.ss_sign(uuid, text, uuid, text, text, text, integer) from public, anon;
grant execute on function public.ss_sign(uuid, text, uuid, text, text, text, integer) to authenticated;

-- checked in-place patches
do $m$
declare src text; a text; b text; f regprocedure;
begin
  -- ss_form: the teacher may arrange / publish their own form; returned_* + own flag
  f := 'public.ss_form(uuid)'::regprocedure;
  select replace(prosrc, chr(13), '') into src from pg_proc where oid = f;
  a := $x$'can', jsonb_build_object('arrange', private.ss_arranger(),$x$;
  b := $x$'can', jsonb_build_object('arrange', coalesce(private.ss_arranger(), false) or (l.user_id = v_me and l.status = 'active' and l.form), 'own', l.user_id = v_me,$x$;
  if position(a in src) = 0 then raise exception 'ss_form can: pattern not found'; end if; src := replace(src, a, b);
  a := $x$'published_at', l.published_at)$x$;
  b := $x$'published_at', l.published_at, 'returned_note', l.returned_note, 'returned_by', l.returned_by, 'returned_at', l.returned_at)$x$;
  if position(a in src) = 0 then raise exception 'ss_form leave: pattern not found'; end if; src := replace(src, a, b);
  execute format('create or replace function public.ss_form(p_leave uuid) returns jsonb language plpgsql security definer set search_path = '''' as %L', src);

  -- ss_publish: a new confirm clears the last ไม่อนุมัติ
  f := 'public.ss_publish(uuid)'::regprocedure;
  select replace(prosrc, chr(13), '') into src from pg_proc where oid = f;
  a := $x$update public.ss_leaves set flow = 'published', published_at = now(), published_by = auth.uid(), rev = rev + 1 where id = p_leave;$x$;
  b := $x$update public.ss_leaves set flow = 'published', published_at = now(), published_by = auth.uid(), rev = rev + 1, returned_note = null, returned_by = null, returned_at = null where id = p_leave;$x$;
  if position(a in src) = 0 then raise exception 'ss_publish: pattern not found'; end if;
  execute format('create or replace function public.ss_publish(p_leave uuid) returns jsonb language plpgsql security definer set search_path = '''' as %L', replace(src, a, b));

  -- readonly_guard: the deputy (often an executive) clears row signatures when denying
  f := 'private.readonly_guard()'::regprocedure;
  select replace(prosrc, chr(13), '') into src from pg_proc where oid = f;
  a := $x$(tg_table_name in ('ss_signs', 'ss_leaves') and$x$;
  b := $x$(tg_table_name in ('ss_signs', 'ss_leaves', 'ss_subs') and$x$;
  if position(a in src) = 0 then raise exception 'readonly_guard: pattern not found'; end if;
  execute format('create or replace function private.readonly_guard() returns trigger language plpgsql security definer set search_path = '''' as %L', replace(src, a, b));
end $m$;
