-- THK-Academic admins are only those set on its own ผู้ดูแลเว็บ screen (owner, 8 Dec 2026: "ต้องให้สิทธิ์ admin ในเว็บ THK-Academic
-- เป็นคนตั้งให้ เราจะไม่โยงจาก Student Life"): Student Life role admin no longer counts here.
create or replace function private.acad_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_staff() and exists (
    select 1 from public.profiles p where p.id = auth.uid() and (p.app_access ->> 'acad_admin') = 'true'), false) $$;

create or replace function public.acad_admin_list() returns table(id uuid, name text, email text, role text, acad boolean)
language sql stable security definer set search_path = '' as $$
  select pr.id, pr.name, pr.email, pr.role, (pr.app_access ->> 'acad_admin') = 'true'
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
  if not p_on and p_user = auth.uid() then raise exception 'เอาสิทธิ์ของตัวเองออกไม่ได้ ให้ผู้ดูแลคนอื่นทำ'; end if;
  update public.profiles pr set app_access = case when p_on then coalesce(pr.app_access, '{}'::jsonb) || '{"acad_admin": true}'::jsonb
                                                  else coalesce(pr.app_access, '{}'::jsonb) - 'acad_admin' end
   where pr.id = p_user;
  select coalesce(nullif(pr.name, ''), pr.email) into v_by from public.profiles pr where pr.id = auth.uid();
  insert into public.registry_history (student_id, action, detail)
  values (null, 'สิทธิ์ผู้ดูแล THK-Academic', v_name || ' · ' || case when p_on then 'ให้สิทธิ์' else 'เอาสิทธิ์ออก' end || ' (โดย ' || coalesce(v_by, '-') || ')');
  return 'ok';
end $$;
