-- THK-Academic: ประวัติการเปลี่ยนแปลง = who did what, when, per menu (owner, 12 Dec 2026, chose ข: audit table for
-- THK-Academic admins + executives, the feature list stays for everyone). Written by triggers on THK-Academic's own
-- tables (and acad_admin_set), never by the page. Read only; nobody can edit or delete a line through the API.

create table public.acad_history (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  menu text not null check (menu in ('sv', 'lp', 'tt', 'sub', 'admins')),
  by_user uuid,
  by_name text,
  action text not null check (length(action) between 1 and 80),
  detail text check (length(detail) <= 1000),
  ref text
);
create index acad_history_menu_at on public.acad_history (menu, at desc);
create index acad_history_at on public.acad_history (at desc);
alter table public.acad_history enable row level security;
revoke all on public.acad_history from anon, authenticated;
grant select on public.acad_history to authenticated;
create policy "acad admins and executives read history" on public.acad_history for select to authenticated
  using ((select private.acad_admin()) or (select private.my_role()) = 'executive');
create policy "staff only: acad history" on public.acad_history as restrictive for select to authenticated
  using ((select private.is_staff()));
create trigger zz_readonly_guard before insert or update or delete on public.acad_history
  for each statement execute function private.readonly_guard();

-- executives who are supervision leaders write sv_room_checks, so the trigger's insert must pass the guard
do $$
declare v text; n text;
begin
  v := pg_get_functiondef('private.readonly_guard()'::regprocedure);
  n := replace(v, '''usage_hourly'')', '''usage_hourly'', ''acad_history'')');
  if n = v then raise exception 'readonly_guard patch did not apply'; end if;
  execute n;
end $$;

create or replace function private.acad_name(p uuid) returns text language sql stable security definer set search_path = '' as
$$ select coalesce(nullif(name, ''), email) from public.profiles where id = p $$;
revoke all on function private.acad_name(uuid) from public, anon, authenticated;

create or replace function private.acad_d(d date) returns text language sql stable set search_path = '' as
$$ select to_char(d, 'DD/MM/') || (extract(year from d)::int + 543) $$;
revoke all on function private.acad_d(date) from public, anon, authenticated;

create or replace function private.acad_log(p_menu text, p_action text, p_detail text, p_ref text default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.acad_history (menu, by_user, by_name, action, detail, ref)
  values (p_menu, auth.uid(), coalesce(private.acad_name(auth.uid()), 'ระบบ'), p_action, left(p_detail, 1000), p_ref)
$$;
revoke all on function private.acad_log(text, text, text, text) from public, anon, authenticated;

create or replace function private.acad_hist_trg() returns trigger language plpgsql security definer set search_path = '' as $$
declare t text := tg_table_name; ch text[] := '{}'; k text;
begin
  if t = 'sv_room_checks' then
    if tg_op = 'INSERT' then
      perform private.acad_log('sv', 'บันทึกนิเทศ', 'ห้อง ' || new.room_code || ' · ' || private.acad_d(new.at_date) || ' · '
        || case new.status when 'open' then 'พบปัญหา' else 'ปกติ' end, new.id::text);
    elsif new.status is distinct from old.status then
      if new.status = 'fixed' then perform private.acad_log('sv', 'แก้ไขแล้ว', 'ห้อง ' || new.room_code || coalesce(' · ' || nullif(new.fixed_note, ''), ''), new.id::text);
      elsif new.status = 'cancelled' then perform private.acad_log('sv', 'ยกเลิกใบนิเทศ', 'ห้อง ' || new.room_code || coalesce(' · ' || nullif(new.cancel_note, ''), ''), new.id::text);
      end if;
    end if;
  elsif t = 'sv_settings' then
    if (new.open_from, new.open_to) is distinct from (old.open_from, old.open_to) then ch := array_append(ch, (('ช่วงเปิดนิเทศ ' || private.acad_d(new.open_from) || ' – ' || private.acad_d(new.open_to)))::text); end if;
    if new.term is distinct from old.term then ch := array_append(ch, (('ภาคเรียน ' || new.term))::text); end if;
    if new.form is distinct from old.form then ch := array_append(ch, ('แก้แบบนิเทศ')::text); end if;
    if new.advice is distinct from old.advice then ch := array_append(ch, ('แก้ข้อเสนอแนะ')::text); end if;
    if new.positions is distinct from old.positions then ch := array_append(ch, ('แก้ตำแหน่งผู้นิเทศ')::text); end if;
    if cardinality(ch) > 0 then perform private.acad_log('sv', 'ตั้งค่านิเทศ', array_to_string(ch, ' · ')); end if;
  elsif t = 'sv_rooms' then
    if tg_op = 'INSERT' then perform private.acad_log('sv', 'ห้องที่นิเทศ', 'เพิ่มห้อง ' || new.code, new.code);
    elsif (new.building, new.name, new.homes, new.active) is distinct from (old.building, old.name, old.homes, old.active) then
      perform private.acad_log('sv', 'ห้องที่นิเทศ', 'แก้ห้อง ' || new.code || case when new.active then '' else ' · ปิดใช้' end, new.code);
    end if;
  elsif t = 'sv_roles' then
    if tg_op = 'DELETE' then perform private.acad_log('sv', 'ผู้บริหาร (นิเทศ)', 'เอาสิทธิ์ออก ' || coalesce(private.acad_name(old.user_id), '-'));
    else perform private.acad_log('sv', 'ผู้บริหาร (นิเทศ)', 'ให้สิทธิ์ ' || coalesce(private.acad_name(new.user_id), '-')); end if;
  elsif t = 'lp_plans' then
    if new.status is distinct from old.status and new.status in ('sent', 'passed', 'returned') then
      perform private.acad_log('lp',
        case new.status when 'sent' then 'ส่ง' when 'passed' then 'ผ่าน' else case when old.status = 'passed' then 'เปิดให้แก้' else 'ส่งกลับให้แก้' end end,
        case new.kind when 'post' then 'บันทึกหลังแผน' else 'แผนการสอน' end || ' · ' || coalesce(new.name, '-') || coalesce(' · ' || new.dept, '')
          || ' · ภาค ' || new.term || case when new.status = 'returned' then coalesce(' · ' || nullif(new.check_note, ''), '') else '' end,
        new.id::text);
    end if;
  elsif t = 'lp_checkers' then
    if tg_op = 'DELETE' then perform private.acad_log('lp', 'ผู้ตรวจแผนการสอน', 'เอาออก ' || coalesce(private.acad_name(old.user_id), '-') || ' · ' || old.dept);
    else perform private.acad_log('lp', 'ผู้ตรวจแผนการสอน', 'ให้ ' || coalesce(private.acad_name(new.user_id), '-') || ' · ' || new.dept); end if;
  elsif t = 'lp_managers' then
    if tg_op = 'DELETE' then perform private.acad_log('lp', 'ผู้กำหนดเวลาส่ง', 'เอาออก ' || coalesce(private.acad_name(old.user_id), '-'));
    else perform private.acad_log('lp', 'ผู้กำหนดเวลาส่ง', 'ให้ ' || coalesce(private.acad_name(new.user_id), '-')); end if;
  elsif t = 'lp_settings' then
    if new.term is distinct from old.term then ch := array_append(ch, (('ภาคเรียน ' || new.term))::text); end if;
    if new.plan_due is distinct from old.plan_due then ch := array_append(ch, (('กำหนดส่งแผน ' || coalesce(private.acad_d(new.plan_due), 'ไม่กำหนด')))::text); end if;
    if new.post_due is distinct from old.post_due then ch := array_append(ch, (('กำหนดส่งบันทึกหลังแผน ' || coalesce(private.acad_d(new.post_due), 'ไม่กำหนด')))::text); end if;
    if new.remind is distinct from old.remind then ch := array_append(ch, (('แจ้งเตือนก่อนกำหนด ' || case when new.remind then 'เปิด' else 'ปิด' end))::text); end if;
    if cardinality(ch) > 0 then perform private.acad_log('lp', 'ตั้งค่าแผนการสอน', array_to_string(ch, ' · ')); end if;
  elsif t = 'ss_leaves' then
    k := case coalesce(new.kind, old.kind) when 'sick' then 'ลาป่วย' when 'personal' then 'ลากิจ' when 'duty' then 'ไปราชการ' else 'อื่น ๆ' end;
    if tg_op = 'INSERT' then
      perform private.acad_log('sub', 'บันทึกการลา', coalesce(private.acad_name(new.user_id), '-') || ' · ' || k || ' · ' || private.acad_d(new.from_date)
        || case when new.to_date <> new.from_date then ' – ' || private.acad_d(new.to_date) else '' end, new.id::text);
    elsif new.status is distinct from old.status and new.status = 'cancelled' then
      perform private.acad_log('sub', 'ยกเลิกการลา', coalesce(private.acad_name(new.user_id), '-') || ' · ' || k || ' · ' || private.acad_d(new.from_date), new.id::text);
    elsif (new.from_date, new.to_date, new.kind) is distinct from (old.from_date, old.to_date, old.kind) then
      perform private.acad_log('sub', 'แก้การลา', coalesce(private.acad_name(new.user_id), '-') || ' · ' || k || ' · ' || private.acad_d(new.from_date)
        || case when new.to_date <> new.from_date then ' – ' || private.acad_d(new.to_date) else '' end, new.id::text);
    end if;
  elsif t = 'ss_subs' then
    if (new.status, new.sub_user) is distinct from (old.status, old.sub_user) and new.status in ('assigned', 'none', 'waiting') then
      k := private.acad_d(new.day) || ' คาบ ' || new.period || ' ม.' || new.grade || '/' || new.room || coalesce(' ' || new.subject, '');
      perform private.acad_log('sub',
        case new.status when 'assigned' then 'จัดครูแทน' when 'none' then 'ไม่จัดครูแทน' else 'กลับเป็นรอจัด' end,
        k || case when new.status = 'assigned' then ' · ครูแทน ' || coalesce(private.acad_name(new.sub_user), '-') else '' end
          || ' (แทน ' || coalesce(private.acad_name(new.orig_user), '-') || ')'
          || case when new.status = 'none' then coalesce(' · ' || nullif(new.note, ''), '') else '' end,
        new.id::text);
    end if;
  elsif t = 'ss_people' then
    if tg_op = 'INSERT' or new.dept is distinct from old.dept then
      perform private.acad_log('sub', 'กลุ่มสาระ', coalesce(private.acad_name(new.user_id), '-') || ' · '
        || case when tg_op = 'UPDATE' then coalesce(old.dept, 'ไม่ระบุ') || ' → ' else '' end || coalesce(new.dept, 'ไม่ระบุ'));
    end if;
  elsif t = 'ss_roles' then
    if tg_op = 'DELETE' then perform private.acad_log('sub', 'ผู้จัดสอนแทน', 'เอาสิทธิ์ออก ' || coalesce(private.acad_name(old.user_id), '-'));
    else perform private.acad_log('sub', 'ผู้จัดสอนแทน', 'ให้สิทธิ์ ' || coalesce(private.acad_name(new.user_id), '-')); end if;
  elsif t = 'tt_teachers' then
    if (new.user_id, new.confirmed) is distinct from (old.user_id, old.confirmed) then
      perform private.acad_log('tt', 'จับคู่ชื่อครู', 'ชื่อในตาราง "' || new.name || '" → ' || coalesce(private.acad_name(new.user_id), 'ยังไม่จับคู่')
        || ' (ภาคเรียน ' || new.term || '/' || new.year || ')');
    end if;
  end if;
  return null;
end $$;
revoke all on function private.acad_hist_trg() from public, anon, authenticated;

create trigger acad_history after insert or update on public.sv_room_checks for each row execute function private.acad_hist_trg();
create trigger acad_history after update on public.sv_settings for each row execute function private.acad_hist_trg();
create trigger acad_history after insert or update on public.sv_rooms for each row execute function private.acad_hist_trg();
create trigger acad_history after insert or delete on public.sv_roles for each row execute function private.acad_hist_trg();
create trigger acad_history after update on public.lp_plans for each row execute function private.acad_hist_trg();
create trigger acad_history after insert or delete on public.lp_checkers for each row execute function private.acad_hist_trg();
create trigger acad_history after insert or delete on public.lp_managers for each row execute function private.acad_hist_trg();
create trigger acad_history after update on public.lp_settings for each row execute function private.acad_hist_trg();
create trigger acad_history after insert or update on public.ss_leaves for each row execute function private.acad_hist_trg();
create trigger acad_history after update on public.ss_subs for each row execute function private.acad_hist_trg();
create trigger acad_history after insert or update on public.ss_people for each row execute function private.acad_hist_trg();
create trigger acad_history after insert or delete on public.ss_roles for each row execute function private.acad_hist_trg();
create trigger acad_history after update on public.tt_teachers for each row execute function private.acad_hist_trg();

-- admin rights live in profiles (Student Life's table): log from acad_admin_set itself
do $$
declare v text; n text;
begin
  v := pg_get_functiondef('public.acad_admin_set(uuid, boolean)'::regprocedure);
  n := replace(v, E'  return ''ok'';', E'  perform private.acad_log(''admins'', ''สิทธิ์ผู้ดูแล THK-Academic'', v_name || '' · '' || case when p_on then ''ให้สิทธิ์'' else ''เอาสิทธิ์ออก'' end);\n  return ''ok'';');
  if n = v then raise exception 'acad_admin_set patch did not apply'; end if;
  execute n;
end $$;

-- earlier lines kept in registry_history (Student Life's log) are copied once
insert into public.acad_history (at, menu, by_user, by_name, action, detail)
select h.at, case when h.action = 'ตารางสอน · จับคู่ชื่อครู' then 'tt' when h.action = 'สิทธิ์ผู้ดูแล THK-Academic' then 'admins'
            when h.action = 'สิทธิ์ผู้จัดสอนแทน' then 'sub' else 'lp' end,
       h.by_user, h.by_name,
       case h.action when 'ตารางสอน · จับคู่ชื่อครู' then 'จับคู่ชื่อครู' when 'สิทธิ์ผู้จัดสอนแทน' then 'ผู้จัดสอนแทน' else h.action end,
       h.detail
  from public.registry_history h
 where h.student_id is null
   and h.action in ('ตารางสอน · จับคู่ชื่อครู', 'สิทธิ์ผู้ดูแล THK-Academic', 'สิทธิ์ผู้จัดสอนแทน', 'ผู้ตรวจแผนการสอน', 'ผู้กำหนดเวลาส่ง', 'ตั้งค่าแผนการสอน');
