-- TK-Academic super admin (owner, 16 Dec 2026: "ตั้งเป็น เอกสิทธิ์ อาจละออ เป็น super admin" → "สิทธิ์เท่าผู้ดูแลทั่วไปทุกอย่าง
-- ไม่ต้องมีป้าย ให้ทำเป็นปกติ ไม่ให้ผู้ดูแลคนอื่นเอาสิทธิ์ของ Super admin ออก").
-- profiles.app_access.acad_super = true: same rights as any TK-Academic admin (acad_admin stays true), no badge;
-- nobody but a super admin can take its admin right away or change the super flag (also guarded on profiles itself,
-- so a Student Life admin editing app_access directly cannot remove it). Set only by SQL (no screen).

create or replace function private.acad_super() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_staff(), false) and coalesce((select (app_access->>'acad_super') = 'true' from public.profiles where id = auth.uid()), false)
$$;
revoke all on function private.acad_super() from public, anon, authenticated;

-- profiles guard: only a super admin (or SQL / service work without a signed-in user) changes the super flag or removes a super admin's admin right
create or replace function private.acad_super_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not private.acad_super()
     and ((old.app_access->'acad_super') is distinct from (new.app_access->'acad_super')
          or ((old.app_access->>'acad_super') = 'true' and (new.app_access->>'acad_admin') is distinct from 'true')) then
    raise exception 'สิทธิ์ผู้ดูแลของบัญชีนี้เปลี่ยนไม่ได้' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.acad_super_guard() from public, anon, authenticated;
create trigger acad_super_guard before update of app_access on public.profiles
  for each row when ((old.app_access->'acad_super') is distinct from (new.app_access->'acad_super') or (old.app_access->>'acad_super') = 'true')
  execute function private.acad_super_guard();

create or replace function public.acad_admin_set(p_user uuid, p_on boolean)
 returns text language plpgsql security definer set search_path to ''
as $function$
declare v_role text; v_name text; v_by text; v_super boolean;
begin
  if not private.acad_admin() then raise exception 'เฉพาะผู้ดูแล THK-Academic' using errcode = '42501'; end if;
  select pr.role, coalesce(nullif(pr.name, ''), pr.email), (pr.app_access->>'acad_super') = 'true' into v_role, v_name, v_super from public.profiles pr where pr.id = p_user;
  if v_role is null or v_role not in ('teacher','inspector','grade_head','counselor','admin','executive') then
    raise exception 'ให้สิทธิ์ได้เฉพาะบุคลากรที่อนุมัติแล้ว'; end if;
  if not p_on and p_user = auth.uid() then raise exception 'เอาสิทธิ์ของตัวเองออกไม่ได้ ให้ผู้ดูแลคนอื่นทำ'; end if;
  if not p_on and coalesce(v_super, false) and not private.acad_super() then raise exception 'เอาสิทธิ์ผู้ดูแลของบัญชีนี้ออกไม่ได้' using errcode = '42501'; end if;
  update public.profiles pr set app_access = case when p_on then coalesce(pr.app_access, '{}'::jsonb) || '{"acad_admin": true}'::jsonb
                                                  else coalesce(pr.app_access, '{}'::jsonb) - 'acad_admin' end
   where pr.id = p_user;
  select coalesce(nullif(pr.name, ''), pr.email) into v_by from public.profiles pr where pr.id = auth.uid();
  insert into public.registry_history (student_id, action, detail)
  values (null, 'สิทธิ์ผู้ดูแล THK-Academic', v_name || ' · ' || case when p_on then 'ให้สิทธิ์' else 'เอาสิทธิ์ออก' end || ' (โดย ' || coalesce(v_by, '-') || ')');
  perform private.acad_log('admins', 'สิทธิ์ผู้ดูแล THK-Academic', v_name || ' · ' || case when p_on then 'ให้สิทธิ์' else 'เอาสิทธิ์ออก' end);
  return 'ok';
end $function$;

-- the list tells the page which admin rights are locked for this caller (no badge: the tick is just disabled)
drop function public.acad_admin_list();
create function public.acad_admin_list()
 returns table(id uuid, name text, email text, role text, acad boolean, locked boolean)
 language sql stable security definer set search_path to ''
as $function$
  select pr.id, pr.name, pr.email, pr.role, (pr.app_access ->> 'acad_admin') = 'true',
         (pr.app_access ->> 'acad_super') = 'true' and not private.acad_super()
    from public.profiles pr
   where private.acad_admin() and pr.role in ('teacher','inspector','grade_head','counselor','admin','executive')
   order by pr.name $function$;
revoke all on function public.acad_admin_list() from public, anon;
grant execute on function public.acad_admin_list() to authenticated;
revoke all on function public.acad_admin_set(uuid, boolean) from public, anon;
grant execute on function public.acad_admin_set(uuid, boolean) to authenticated;

-- เอกสิทธิ์ อาจละออ (aesit31@thk.ac.th) = super admin
update public.profiles set app_access = coalesce(app_access, '{}'::jsonb) || '{"acad_admin": true, "acad_super": true}'::jsonb
 where id = (select id from auth.users where lower(email) = 'aesit31@thk.ac.th');
