-- ss_item_delete (17 Dec 2026, owner: "สามารถลบปุ่มในวันนั้นๆ ได้" → delete one period or every period of a day from the daily
-- substitute table; the leave's own teacher + arrangers; a form leave only before it is confirmed). Deleted = status 'cancelled'
-- (the same state a cancelled leave gives its periods: kept for history, gone from lists and the form).
create or replace function public.ss_item_delete(p_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare x record; l public.ss_leaves; v_me text := private.ss_me(); v_err text; n int := 0; told uuid[] := '{}';
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_ids is null or cardinality(p_ids) = 0 or cardinality(p_ids) > 100 then raise exception 'เลือก 1–100 คาบ' using errcode = '22023'; end if;
  for x in select * from public.ss_subs where id = any (p_ids) and status <> 'cancelled' order by day, period for update loop
    perform private.ss_need_item(x.id);
    select * into l from public.ss_leaves where id = x.leave_id for update;
    if l.status <> 'active' then raise exception 'การลานี้ถูกยกเลิกแล้ว' using errcode = '22023'; end if;
    if l.form and l.flow <> 'draft' then raise exception 'ยืนยันส่งหัวหน้ากลุ่มสาระแล้ว ลบคาบไม่ได้ (ถ้าต้องแก้ ให้หัวหน้ากลุ่มสาระ / รองฯ ไม่อนุมัติเพื่อส่งกลับ)' using errcode = '22023'; end if;
    if x.status = 'assigned' and x.kind = 'swap' then
      v_err := private.ss_swap_undo_err(x.id);
      if v_err <> '' then raise exception '%', v_err using errcode = '23P01'; end if;
    end if;
    if x.status = 'assigned' and x.sub_user is not null and (not l.form or x.notified_rev > 0) then told := told || x.sub_user; end if;
    update public.ss_subs set status = 'cancelled', sub_user = null, at = now(),
           log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'delete', 'by', v_me, 'from', x.sub_user))
     where id = x.id;
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'ไม่พบคาบที่เลือก หรือถูกลบไปแล้ว' using errcode = 'P0002'; end if;
  if cardinality(told) > 0 then
    perform private.push_notify(array(select distinct u from unnest(told) u), 'จัดสอนแทน: ยกเลิกคาบสอนแทน', 'มีคาบสอนแทนของคุณถูกลบ · แตะเพื่อดู', '#/sub', 'sub-cancel');
  end if;
  return jsonb_build_object('ok', true, 'deleted', n);
end $$;
revoke all on function public.ss_item_delete(uuid[]) from public, anon;
grant execute on function public.ss_item_delete(uuid[]) to authenticated;
