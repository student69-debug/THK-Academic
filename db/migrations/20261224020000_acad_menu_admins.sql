-- Admins per menu (owner, 24 Dec 2026: "ตั้งค่าผู้ดูแลแต่ละเมนู … คนดูแลแต่ละเมนูจะไม่เหมือนกัน").
-- A main TK-Academic admin (private.acad_admin) keeps every menu and is the only one who sets menu admins.
-- A menu admin has the admin rights of THAT menu only: every admin check of the menu now asks private.acad_menu('<menu>').
-- 'news' = ข่าวสารและประกาศ + ปฏิทิน. Executives stay read-only (readonly_guard), so they cannot be a menu admin.
create table public.acad_menu_admins (
  menu text not null check (menu in ('sv', 'lp', 'rs', 'tt', 'sub', 'ol', 'mx', 'news')),
  user_id uuid not null references auth.users (id) on delete cascade,
  by_name text,
  at timestamptz not null default now(),
  primary key (menu, user_id)
);
create index acad_menu_admins_user on public.acad_menu_admins (user_id);
alter table public.acad_menu_admins enable row level security;
revoke all on public.acad_menu_admins from anon, authenticated;
grant select on public.acad_menu_admins to authenticated;
create policy "staff read menu admins" on public.acad_menu_admins for select to authenticated using ((select private.is_staff()));
create policy "staff only: menu admins" on public.acad_menu_admins as restrictive for select to authenticated using ((select private.is_staff()));
create trigger zz_readonly_guard before insert or update or delete on public.acad_menu_admins for each statement execute function private.readonly_guard();

create function private.acad_menu(p_menu text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.acad_admin() or (private.is_staff() and exists (
    select 1 from public.acad_menu_admins m where m.menu = p_menu and m.user_id = auth.uid())), false) $$;
create function private.acad_menu_any() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.acad_admin() or (private.is_staff() and exists (
    select 1 from public.acad_menu_admins m where m.user_id = auth.uid())), false) $$;
revoke all on function private.acad_menu(text), private.acad_menu_any() from public, anon;
grant execute on function private.acad_menu(text), private.acad_menu_any() to authenticated;

create function public.acad_menu_admin_set(p_menu text, p_user uuid, p_on boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_name text; v_role text; v_label text;
begin
  if auth.uid() is null or not coalesce(private.acad_admin(), false) then raise exception 'เฉพาะผู้ดูแลเว็บ TK-Academic' using errcode = '42501'; end if;
  v_label := case p_menu when 'sv' then 'นิเทศบรรยากาศห้องเรียน' when 'lp' then 'แผนการสอน' when 'rs' then 'วิจัยในชั้นเรียน' when 'tt' then 'ตารางสอน'
    when 'sub' then 'จัดสอนแทน' when 'ol' then 'TK Online Classroom' when 'mx' then 'ศูนย์สอบจำลอง' when 'news' then 'ข่าวสารและประกาศ / ปฏิทิน' end;
  if v_label is null then raise exception 'ไม่พบเมนูนี้' using errcode = '22023'; end if;
  select coalesce(nullif(name, ''), email), role into v_name, v_role from public.profiles where id = p_user;
  if p_on then
    if v_role = 'executive' then raise exception 'บัญชีผู้บริหารเป็นแบบดูอย่างเดียว ตั้งเป็นผู้ดูแลเมนูไม่ได้' using errcode = '22023'; end if;
    if not exists (select 1 from public.profiles where id = p_user and staff_status = 'active' and role in ('teacher', 'inspector', 'grade_head', 'counselor', 'admin')) then
      raise exception 'ตั้งได้เฉพาะบุคลากรที่อนุมัติแล้ว' using errcode = '22023'; end if;
    insert into public.acad_menu_admins (menu, user_id, by_name) values (p_menu, p_user, private.acad_name(auth.uid())) on conflict do nothing;
  else
    delete from public.acad_menu_admins where menu = p_menu and user_id = p_user;
  end if;
  if found then perform private.acad_log('admins', 'ผู้ดูแลเมนู', case when p_on then 'ให้สิทธิ์ ' else 'เอาสิทธิ์ออก ' end || coalesce(v_name, '-') || ' · ' || v_label); end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.acad_menu_admin_set(text, uuid, boolean) from public, anon;
grant execute on function public.acad_menu_admin_set(text, uuid, boolean) to authenticated;

-- every admin check of a menu: private.acad_admin() -> private.acad_menu('<menu>')
do $$
declare r record; s text; n text; f oid;
begin
  for r in select * from (values
    ('sv', array['private.sv_leader', 'public.sv_role_set', 'public.sv_room_cancel', 'public.sv_room_save', 'public.sv_room_upsert', 'public.sv_settings_save']),
    ('lp', array['private.lp_manager', 'public.lp_check', 'public.lp_checker_set', 'public.lp_manager_set', 'public.lp_overview', 'public.lp_reopen', 'public.lp_review', 'public.lp_settings_save']),
    ('rs', array['private.rs_judge_ok', 'private.rs_upload_ok', 'public.rs_judge_set', 'public.rs_overview', 'public.rs_term_save']),
    ('tt', array['public.tt_teacher_set', 'public.tt_teacher_set_many']),
    ('sub', array['private.ss_arranger', 'public.ss_heads_set', 'public.ss_place_save', 'public.ss_role_set', 'public.ss_settings_save']),
    ('ol', array['public.ol_set']),
    ('mx', array['private.mx_manager', 'public.mx_staff_set']),
    ('news', array['private.acad_editor', 'public.acad_editor_set', 'public.acad_member_apply', 'public.acad_member_set', 'public.acad_member_wait_count']),
    ('*', array['public.sv_staff_list'])) v(menu, fns)
  loop
    for i in 1 .. cardinality(r.fns) loop
      f := r.fns[i]::regproc;
      s := pg_get_functiondef(f);
      n := replace(s, 'private.acad_admin()', case when r.menu = '*' then 'private.acad_menu_any()' else 'private.acad_menu(' || quote_literal(r.menu) || ')' end);
      if n = s then raise exception 'pattern not found in %', r.fns[i]; end if;
      execute n;
    end loop;
  end loop;

  -- who gets the work when nobody is set for a กลุ่มสาระ: main admins + that menu's admins
  for r in select * from (values
    ('lp', 'private.lp_route', $x$coalesce((p.app_access->>'acad_admin')::boolean, false)$x$, 'p'),
    ('rs', 'private.rs_route', $x$coalesce((p.app_access->>'acad_admin')::boolean, false)$x$, 'p'),
    ('sub', 'private.ss_admins_except', $x$coalesce((pr.app_access ->> 'acad_admin')::boolean, false)$x$, 'pr'),
    ('sub', 'private.ss_heads_of', $x$coalesce((pr.app_access ->> 'acad_admin')::boolean, false)$x$, 'pr'),
    ('sub', 'public.ss_people', $x$(p.app_access ->> 'acad_admin') = 'true'$x$, 'p')) v(menu, fn, pat, al)
  loop
    s := pg_get_functiondef(r.fn::regproc);
    n := replace(s, r.pat, '(' || r.pat || ' or exists (select 1 from public.acad_menu_admins ma where ma.menu = ' || quote_literal(r.menu) || ' and ma.user_id = ' || r.al || '.id))');
    if n = s then raise exception 'pattern not found in %', r.fn; end if;
    execute n;
  end loop;
end $$;

alter policy "read lp plans" on public.lp_plans using (
  user_id = (select auth.uid()) or (select private.acad_menu('lp')) or (select private.my_role()) = 'executive'
  or dept in (select c.dept from public.lp_checkers c where c.user_id = (select auth.uid())));
alter policy "read rs works" on public.rs_works using (
  user_id = (select auth.uid()) or (select private.acad_menu('rs')) or (select private.my_role()) = 'executive'
  or dept in (select j.dept from public.rs_judges j where j.user_id = (select auth.uid())));
alter policy "read rs scores" on public.rs_scores using (
  judge_id = (select auth.uid()) or (select private.acad_menu('rs')) or (select private.my_role()) = 'executive');
alter policy "own or admin read sv roles" on public.sv_roles using (user_id = (select auth.uid()) or (select private.acad_menu('sv')));
-- a menu admin reads that menu's history (news = calendar too)
alter policy "acad admins and executives read history" on public.acad_history using (
  (select private.acad_admin()) or (select private.my_role()) = 'executive'
  or ((select private.is_staff()) and case menu when 'cal' then 'news' else menu end in (select m.menu from public.acad_menu_admins m where m.user_id = (select auth.uid()))));

-- (applied as ss_people_menu_admins) the settings pages of แผนการสอน / วิจัย list teachers per กลุ่มสาระ through ss_people()
do $$
declare s text; n text;
begin
  s := pg_get_functiondef('public.ss_people()'::regprocedure);
  n := replace(s, 'perform private.ss_need_arranger();', 'if not (private.acad_menu(''lp'') or private.acad_menu(''rs'')) then perform private.ss_need_arranger(); end if;');
  if n = s then raise exception 'pattern not found in ss_people'; end if;
  execute n;
end $$;
