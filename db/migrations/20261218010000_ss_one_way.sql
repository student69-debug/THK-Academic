-- จัดสอนแทน: one way per leave (owner, 18 Dec 2026)
-- sub = only a teacher of the SAME กลุ่มสาระ who is free that period · swap = only แลกคาบ (same class, same week; unchanged)
-- worksheet = any free teacher (the paper: "มอบหมายให้ครูต่างกลุ่มสาระเข้าปฏิบัติหน้าที่แทน")
-- leaves with no way (old flow) or several ways (made before this) keep the old rules for the ways they have.

create or replace function private.ss_fit_err(p_id uuid, p_kind text, p_user uuid, p_ways text[] default null)
returns text language sql stable security definer set search_path = '' as $$
  with w as (select coalesce(p_ways, l.ways, '{}') w, s.orig_user from public.ss_subs s join public.ss_leaves l on l.id = s.leave_id where s.id = p_id)
  select coalesce((select case
    when p_kind is null or p_kind = 'none' or not (w.w && array['sub', 'swap', 'worksheet']) then ''
    when p_kind = 'swap' then case when 'swap' = any (w.w) then '' else 'การลานี้เลือกแนวทางจัดสอนแทน แลกคาบไม่ได้' end
    when p_kind = 'sub' then case
      when 'worksheet' = any (w.w) then ''
      when 'sub' <> all (w.w) then 'การลานี้เลือกแนวทางแลกคาบ จัดสอนแทนไม่ได้'
      when exists (select 1 from public.ss_people a join public.ss_people b on b.user_id = p_user
                   where a.user_id = w.orig_user and a.dept is not null and a.dept = b.dept) then ''
      else 'สอนแทนได้เฉพาะครูกลุ่มสาระเดียวกับครูผู้ลา' end
    else '' end from w), '');
$$;
revoke all on function private.ss_fit_err(uuid, text, uuid, text[]) from public, anon, authenticated;

do $mig$
declare s text; n text;
begin
  -- ss_leave_save: one way only; an edit may not leave assigned periods that no longer fit
  s := replace(pg_get_functiondef('public.ss_leave_save(jsonb)'::regprocedure), chr(13), '');
  n := replace(s, $a$if not v_ways <@ array['sub', 'swap', 'worksheet'] then raise exception 'แนวทางที่เลือกไม่ถูกต้อง' using errcode = '22023'; end if;$a$,
    $a$if not v_ways <@ array['sub', 'swap', 'worksheet'] then raise exception 'แนวทางที่เลือกไม่ถูกต้อง' using errcode = '22023'; end if;
  if (select count(distinct x) from unnest(v_ways) x) > 1 then raise exception 'เลือกความประสงค์ได้ 1 แนวทาง' using errcode = '22023'; end if;$a$);
  if n = s then raise exception 'patch 1 not applied'; end if; s := n;
  n := replace(s, $a$    if v_err is not null then raise exception '%', v_err using errcode = '23P01'; end if;
  end if;$a$, $a$    if v_err is not null then raise exception '%', v_err using errcode = '23P01'; end if;
    if v_ways is distinct from v_old.ways and exists (select 1 from public.ss_subs s where s.leave_id = v_id and s.status = 'assigned'
        and s.day between v_from and v_to and private.ss_fit_err(s.id, s.kind, s.sub_user, v_ways) <> '') then
      raise exception 'มีคาบที่จัดไว้ไม่ตรงกับแนวทางใหม่ ให้เปลี่ยนคาบเหล่านั้นเป็นรอจัดก่อน' using errcode = '23P01'; end if;
  end if;$a$);
  if n = s then raise exception 'patch 2 not applied'; end if;
  execute n;

  -- ss_choose: check the way before saving
  s := replace(pg_get_functiondef('public.ss_choose(uuid, jsonb)'::regprocedure), chr(13), '');
  n := replace(s, $a$    if v_user is null or v_user = x.orig_user then raise exception 'เลือกครูผู้สอนแทน' using errcode = '22023'; end if;$a$,
    $a$    if v_user is null or v_user = x.orig_user then raise exception 'เลือกครูผู้สอนแทน' using errcode = '22023'; end if;
    v_err := private.ss_fit_err(x.id, 'sub', v_user);
    if v_err <> '' then raise exception '%', v_err using errcode = '22023'; end if;$a$);
  if n = s then raise exception 'patch 3 not applied'; end if; s := n;
  n := replace(s, $a$  elsif v_kind = 'swap' then
$a$, $a$  elsif v_kind = 'swap' then
    v_err := private.ss_fit_err(x.id, 'swap', v_user);
    if v_err <> '' then raise exception '%', v_err using errcode = '22023'; end if;
$a$);
  if n = s then raise exception 'patch 4 not applied'; end if;
  execute n;

  -- ss_auto: pick only what the way allows
  s := replace(pg_get_functiondef('public.ss_auto(uuid, date, uuid)'::regprocedure), chr(13), '');
  n := replace(s, $a$where k.busy = '' and k.has_tt limit 15 loop$a$,
    $a$where k.busy = '' and k.has_tt and private.ss_fit_err(it.id, 'sub', k.user_id) = '' limit 15 loop$a$);
  if n = s then raise exception 'patch 5 not applied'; end if; s := n;
  n := replace(s, $a$select * into o from private.ss_swap_options(it.id) limit 1;$a$,
    $a$select * into o from private.ss_swap_options(it.id) so where private.ss_fit_err(it.id, 'swap', so.user_id) = '' limit 1;$a$);
  if n = s then raise exception 'patch 6 not applied'; end if;
  execute n;

  -- ss_choices: tell the page which way the leave has
  s := replace(pg_get_functiondef('public.ss_choices(uuid)'::regprocedure), chr(13), '');
  n := replace(s, $a$'max_run', (select max_run$a$,
    $a$'ways', (select l.ways from public.ss_subs x join public.ss_leaves l on l.id = x.leave_id where x.id = p_id),
    'max_run', (select max_run$a$);
  if n = s then raise exception 'patch 7 not applied'; end if;
  execute n;
end $mig$;
