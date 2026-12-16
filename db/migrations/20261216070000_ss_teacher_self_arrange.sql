-- จัดสอนแทน: teachers record and arrange their OWN leave (owner, 16 Dec 2026: "ครูนั้นๆ ทำเอง … ครูที่ล็อกอินเป็นคนจัดหาให้มาสอนแทน").
-- Arrangers / TK-Academic admins still arrange anyone's. A teacher reaches only own new-flow (form) leaves.

-- arranger, or the signed-in staff member whose own form leave this is
create or replace function private.ss_need_leave(p_leave uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if private.ss_arranger() then return; end if;
  if not exists (select 1 from public.ss_leaves l where l.id = p_leave and l.user_id = auth.uid() and l.form) then
    raise exception 'จัดได้เฉพาะการลาของตัวเอง' using errcode = '42501'; end if;
end $$;
revoke all on function private.ss_need_leave(uuid) from public, anon, authenticated;

create or replace function private.ss_need_item(p_item uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.ss_need_leave((select s.leave_id from public.ss_subs s where s.id = p_item));
end $$;
revoke all on function private.ss_need_item(uuid) from public, anon, authenticated;

do $$
declare f text; d text; n text; t text[];
begin
  foreach t slice 1 in array array[
    array['public.ss_choose(uuid,jsonb)', 'perform private.ss_need_item(p_id);'],
    array['public.ss_lock(uuid,boolean)', 'perform private.ss_need_item(p_id);'],
    array['public.ss_choices(uuid)', 'perform private.ss_need_item(p_id);'],
    array['public.ss_auto(uuid,date,uuid)', 'perform private.ss_need_leave(p_leave);'],
    array['public.ss_publish(uuid)', 'perform private.ss_need_leave(p_leave);'],
    array['public.ss_leave_cancel(uuid)', 'perform private.ss_need_leave(p_id);']] loop
    f := t[1]; d := pg_get_functiondef(f::regprocedure);
    n := replace(d, 'perform private.ss_need_arranger();', t[2]);
    if n = d then raise exception 'patch % : pattern not found', f; end if;
    execute n;
  end loop;

  -- ss_leave_save: a non-arranger saves only own form leaves
  d := pg_get_functiondef('public.ss_leave_save(jsonb)'::regprocedure);
  n := replace(d, 'perform private.ss_need_arranger();', $q$if auth.uid() is null or not coalesce(private.is_staff(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not private.ss_arranger() then
    if v_id is not null then
      if not exists (select 1 from public.ss_leaves l where l.id = v_id and l.user_id = auth.uid() and l.form) then
        raise exception 'แก้ได้เฉพาะการลาของตัวเอง' using errcode = '42501'; end if;
    elsif v_user is distinct from auth.uid() or not v_form then
      raise exception 'บันทึกได้เฉพาะการลาของตัวเอง' using errcode = '42501';
    end if;
  end if;$q$);
  if n = d then raise exception 'patch ss_leave_save: pattern not found'; end if;
  execute n;

  -- ss_leave_list: arrangers see every leave, others only their own
  d := pg_get_functiondef('public.ss_leave_list()'::regprocedure);
  n := replace(replace(d, 'perform private.ss_need_arranger();',
      $q$if auth.uid() is null or not coalesce(private.is_staff(), false) then raise exception 'forbidden' using errcode = '42501'; end if;$q$),
    'where l.to_date >= private.ss_today() - 120', 'where l.to_date >= private.ss_today() - 120 and ((select private.ss_arranger()) or l.user_id = auth.uid())');
  if n = d or position('l.user_id = auth.uid()' in n) = 0 then raise exception 'patch ss_leave_list: pattern not found'; end if;
  execute n;
end $$;
