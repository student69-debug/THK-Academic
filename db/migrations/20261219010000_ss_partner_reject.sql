-- จัดสอนแทน / แลกคาบ (owner, 19 Dec 2026): the teacher asked to take a period (swap partner or substitute) may refuse it
-- with a reason: that period goes back to รอจัด, signatures after it are cleared (ss_after_edit), the leave teacher is told.
-- ss_list also says whether a row needs the partner's signature (forms with subject_kind), for the timetable-by-date view.
do $mig$
declare s text; n text;
begin
  s := replace(pg_get_functiondef('public.ss_sign(uuid, text, uuid, text, text, text, integer)'::regprocedure), chr(13), '');
  n := replace(s, 'v_rows uuid[]; v_who text;', 'v_rows uuid[]; v_who text; v_x public.ss_subs;');
  n := replace(n, $a$  if p_role in ('head', 'deputy') and p_decision = 'deny' then$a$, $a$  if p_role = 'row' and p_decision = 'deny' then
    if v_note is null or length(v_note) < 3 or length(v_note) > 200 then raise exception 'ระบุเหตุผลที่ปฏิเสธ 3–200 ตัวอักษร' using errcode = '22023'; end if;
    v_who := private.ss_swap_undo_err(p_item);
    if v_who <> '' then raise exception '%', v_who using errcode = '23P01'; end if;
    select * into v_x from public.ss_subs where id = p_item for update;
    select coalesce(name, email) into v_who from public.profiles where id = v_me;
    update public.ss_subs set kind = null, sub_user = null, status = 'waiting', note = null, locked = false,
      swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null, by_name = v_who, at = now(),
      log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'reject', 'by', v_who, 'from', v_me, 'note', v_note)) where id = p_item;
    perform private.ss_after_edit(p_item, null);
    perform private.push_notify(array(select distinct u from unnest(array[l.user_id, l.by_user]) u where u is not null and u <> v_me),
      'จัดสอนแทน: ครูปฏิเสธ' || case when v_x.kind = 'swap' then 'การแลกคาบ' else 'คาบสอนแทน' end,
      left(coalesce(v_who, '') || ' · ' || to_char(v_x.day, 'DD/MM') || ' คาบ ' || v_x.period || ' ม.' || v_x.grade || '/' || v_x.room || ' · เหตุผล: ' || v_note || ' · เลือกครูใหม่', 300),
      '#/sub/leave/' || p_leave, 'sub-rejected');
    return jsonb_build_object('ok', true, 'flow', 'published');
  end if;
  if p_role in ('head', 'deputy') and p_decision = 'deny' then$a$);
  if n = s or position('v_x public.ss_subs' in n) = 0 then raise exception 'ss_sign patch not applied'; end if;
  execute n;

  s := replace(pg_get_functiondef('public.ss_list(date, date)'::regprocedure), chr(13), '');
  n := replace(s, $a$'signed_at', s.signed_at)$a$, $a$'signed_at', s.signed_at, 'need_sign', l.subject_kind is not null)$a$);
  if n = s then raise exception 'ss_list patch not applied'; end if;
  execute n;
end $mig$;
