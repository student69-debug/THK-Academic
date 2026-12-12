-- THK-Academic admins send a notification to chosen people or everyone (owner, 12 Dec 2026, on ผู้ดูแลเว็บ).
-- Goes through push_notify with a THK-Academic url, so it lands only in THK-Academic's bell (acad_notices) and THK-Academic devices.
create or replace function public.acad_push_many(p_users uuid[], p_title text, p_body text)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare v_ids uuid[]; v_dev int;
begin
  if not coalesce(private.acad_admin(), false) then raise exception 'เฉพาะผู้ดูแล THK-Academic' using errcode = '42501'; end if;
  if p_users is null or cardinality(p_users) = 0 or cardinality(p_users) > 1000 then raise exception 'เลือกผู้รับ 1–1000 คน' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_title, ''))) not between 1 and 80 then raise exception 'หัวข้อ 1–80 ตัวอักษร' using errcode = '22023'; end if;
  if length(coalesce(p_body, '')) > 300 then raise exception 'ข้อความไม่เกิน 300 ตัวอักษร' using errcode = '22023'; end if;
  if (select count(distinct n.at) from public.acad_notices n where n.tag = 'acad-admin' and n.at > now() - interval '1 hour') >= 20 then
    raise exception 'ส่งได้ไม่เกิน 20 ครั้งต่อชั่วโมง' using errcode = '22023'; end if;
  select array_agg(p.id) into v_ids from public.profiles p
   where p.id = any (p_users) and p.role not in ('pending', 'parent', 'security');
  if v_ids is null then raise exception 'ไม่มีผู้รับที่ส่งได้' using errcode = '22023'; end if;
  v_dev := private.push_notify(v_ids, btrim(p_title), coalesce(p_body, ''), '#/academic', 'acad-admin');
  perform private.acad_log('admins', 'ส่งการแจ้งเตือน', btrim(p_title) || ' · ' || cardinality(v_ids) || ' คน', null);
  return jsonb_build_object('people', cardinality(v_ids), 'with_device', v_dev);
end $function$;
revoke all on function public.acad_push_many(uuid[], text, text) from public, anon;
grant execute on function public.acad_push_many(uuid[], text, text) to authenticated;
