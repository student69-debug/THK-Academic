-- THK-Academic: screen to turn the site-only admin right on / off (owner, 8 Dec 2026: "ทำหน้าจอเปิดปิดสิทธิ์ admin THK-Academic").
-- Any THK-Academic admin may grant / remove it; Student Life admins are always admins here (cannot be removed).
create or replace function public.acad_admin_list() returns table(id uuid, name text, email text, role text, acad boolean)
language sql stable security definer set search_path = '' as $$
  select pr.id, pr.name, pr.email, pr.role, pr.role = 'admin' or (pr.app_access ->> 'acad_admin') = 'true'
    from public.profiles pr
   where private.acad_admin() and pr.role in ('teacher','inspector','grade_head','counselor','admin','executive')
   order by pr.name $$;

create or replace function public.acad_admin_set(p_user uuid, p_on boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_name text; v_by text;
begin
  if not private.acad_admin() then raise exception 'เฉพาะผู้ดูแล THK-Academic' using errcode = '42501'; end if;
  select pr.role, coalesce(nullif(pr.name, ''), pr.email) into v_role, v_name from public.profiles pr where pr.id = p_user;
  if v_role is null or v_role not in ('teacher','inspector','grade_head','counselor','admin','executive') then
    raise exception 'ให้สิทธิ์ได้เฉพาะบุคลากรที่อนุมัติแล้ว'; end if;
  if v_role = 'admin' then raise exception 'ผู้ดูแลระบบ Student Life เป็นผู้ดูแล THK-Academic อยู่แล้ว'; end if;
  if not p_on and p_user = auth.uid() then raise exception 'เอาสิทธิ์ของตัวเองออกไม่ได้ ให้ผู้ดูแลคนอื่นทำ'; end if;
  update public.profiles pr set app_access = case when p_on then coalesce(pr.app_access, '{}'::jsonb) || '{"acad_admin": true}'::jsonb
                                                  else coalesce(pr.app_access, '{}'::jsonb) - 'acad_admin' end
   where pr.id = p_user;
  select coalesce(nullif(pr.name, ''), pr.email) into v_by from public.profiles pr where pr.id = auth.uid();
  insert into public.registry_history (student_id, action, detail)
  values (null, 'สิทธิ์ผู้ดูแล THK-Academic', v_name || ' · ' || case when p_on then 'ให้สิทธิ์' else 'เอาสิทธิ์ออก' end || ' (โดย ' || coalesce(v_by, '-') || ')');
  return 'ok';
end $$;

revoke all on function public.acad_admin_list(), public.acad_admin_set(uuid, boolean) from public, anon;
grant execute on function public.acad_admin_list(), public.acad_admin_set(uuid, boolean) to authenticated;
