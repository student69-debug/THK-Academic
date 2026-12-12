-- แผนการสอน: "ผู้กำหนดเวลาส่ง" — people the THK-Academic admin picks may set the two due dates (plan_due, post_due) only.
create table public.lp_managers (user_id uuid primary key, by_name text, at timestamptz not null default now());
alter table public.lp_managers enable row level security;
revoke all on public.lp_managers from anon, authenticated;
grant select on public.lp_managers to authenticated;
create policy "staff read lp managers" on public.lp_managers for select to authenticated using ((select private.is_staff()));
create policy "staff only: lp managers" on public.lp_managers as restrictive for select to authenticated using ((select private.is_staff()));
create trigger zz_readonly_guard before insert or update or delete on public.lp_managers for each statement execute function private.readonly_guard();

create or replace function private.lp_manager() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.acad_admin(), false) or (coalesce(private.is_staff(), false) and exists (select 1 from public.lp_managers m where m.user_id = auth.uid())) $$;
revoke all on function private.lp_manager() from public, anon, authenticated;

create or replace function public.lp_manager_set(p_user uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_me text;
begin
  if auth.uid() is null or not private.acad_admin() then raise exception 'เฉพาะผู้ดูแล THK-Academic' using errcode = '42501'; end if;
  select coalesce(name, email) into v_name from public.profiles where id = p_user and role not in ('pending', 'parent', 'security');
  if v_name is null then raise exception 'ไม่พบบัญชีครูนี้' using errcode = '22023'; end if;
  select coalesce(name, email) into v_me from public.profiles where id = auth.uid();
  if p_on then insert into public.lp_managers (user_id, by_name) values (p_user, v_me) on conflict do nothing;
  else delete from public.lp_managers where user_id = p_user; end if;
  insert into public.registry_history (student_id, action, detail)
  values (null, 'ผู้กำหนดเวลาส่งแผนการสอน', case when p_on then 'ให้สิทธิ์ ' else 'เอาสิทธิ์ออก ' end || v_name || ' (THK-Academic)');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.lp_due_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_pd date; v_qd date;
begin
  if auth.uid() is null or not private.lp_manager() then raise exception 'เฉพาะผู้ดูแล / ผู้กำหนดเวลาส่ง' using errcode = '42501'; end if;
  begin v_pd := nullif(p->>'plan_due', '')::date; v_qd := nullif(p->>'post_due', '')::date;
  exception when others then raise exception 'วันที่ไม่ถูกต้อง' using errcode = '22023'; end;
  update public.lp_settings set plan_due = v_pd, post_due = v_qd,
    by_name = (select coalesce(name, email) from public.profiles where id = auth.uid()), updated_at = now() where id = 1;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.lp_manager_set(uuid, boolean), public.lp_due_save(jsonb) from public, anon;
grant execute on function public.lp_manager_set(uuid, boolean), public.lp_due_save(jsonb) to authenticated;
