-- THK-Academic: each person's own position line for the home-page header (owner, 13 Dec 2026, chose "ก" = everyone sets their own).
-- Own table (not profiles: that is Student Life's); read = staff (one row per person, no personal data beyond a job title).
create table if not exists public.acad_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  position text check (position is null or length(position) between 1 and 100),
  updated_at timestamptz not null default now()
);
alter table public.acad_profiles enable row level security;
revoke all on public.acad_profiles from anon, authenticated;
grant select on public.acad_profiles to authenticated;
create policy "staff read acad_profiles" on public.acad_profiles for select to authenticated using ((select private.is_staff()));
create policy "staff only" on public.acad_profiles as restrictive for select to authenticated using ((select private.is_staff()));
create trigger zz_readonly_guard before insert or update or delete on public.acad_profiles
  for each statement execute function private.readonly_guard();

-- executives (the deputy who asked) may set their own position: allowlist the table in the read-only guard (checked in-place patch)
do $$
declare v_src text;
  v_new text;
begin
  v_src := pg_get_functiondef('private.readonly_guard'::regproc);
  v_new := replace(v_src, '''acad_history'')', '''acad_history'', ''acad_profiles'')');
  if v_new = v_src then raise exception 'readonly_guard patch did not apply'; end if;
  execute v_new;
end $$;

alter table public.acad_history drop constraint acad_history_menu_check;
alter table public.acad_history add constraint acad_history_menu_check check (menu = any (array['sv','lp','tt','sub','admins','ol','home']));

create or replace function public.acad_position_set(p_position text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v text := nullif(btrim(regexp_replace(coalesce(p_position, ''), '\s+', ' ', 'g')), '');
  o text;
begin
  if not coalesce(private.is_staff(), false) then raise exception 'ใช้ได้เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  if length(coalesce(v, '')) > 100 then raise exception 'ตำแหน่งยาวเกิน 100 ตัวอักษร' using errcode = '22023'; end if;
  select position into o from public.acad_profiles where user_id = auth.uid();
  insert into public.acad_profiles (user_id, position) values (auth.uid(), v)
  on conflict (user_id) do update set position = excluded.position, updated_at = now();
  if o is distinct from v then perform private.acad_log('home', 'ตั้งตำแหน่งของตัวเอง', coalesce(v, '(ลบตำแหน่ง)')); end if;
  return jsonb_build_object('ok', true, 'position', v);
end $$;
revoke all on function public.acad_position_set(text) from public, anon;
grant execute on function public.acad_position_set(text) to authenticated;
