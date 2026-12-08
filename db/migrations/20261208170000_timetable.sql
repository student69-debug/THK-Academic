-- ตารางสอน (class timetable) · design: THK-Academic/docs/superpowers/specs/2026-12-08-timetable-design.md
-- Shared with Student Life: confirmed teacher names fill public.teacher_subjects (subject_code 'tt:…'),
-- so subject teachers see the behaviour of the classes they teach. The timetable rows themselves were
-- loaded separately (they hold teachers' names; never commit them).

create table public.tt_periods (
  year int not null, term int not null check (term in (1, 2)),
  period int not null check (period between 0 and 15),
  starts time not null, ends time not null check (ends > starts),
  primary key (year, term, period));

create table public.tt_slots (
  year int not null, term int not null check (term in (1, 2)),
  grade int not null check (grade between 1 and 6),
  room int not null check (room between 1 and 40),
  day int not null check (day between 1 and 5),          -- 1 = Monday
  period int not null check (period between 0 and 15),
  kind text not null check (kind in ('homeroom', 'break', 'activity', 'class')),
  subject text check (length(subject) <= 60),
  teacher text check (length(teacher) <= 60),            -- short name as printed
  place text check (length(place) <= 30),
  primary key (year, term, grade, room, day, period));
create index tt_slots_teacher on public.tt_slots (year, term, teacher);

create table public.tt_teachers (
  year int not null, term int not null check (term in (1, 2)),
  name text not null check (length(name) between 1 and 60),
  user_id uuid references public.profiles(id) on delete set null,
  confirmed boolean not null default false,
  by_name text, at timestamptz not null default now(),
  primary key (year, term, name));
create index tt_teachers_user on public.tt_teachers (user_id);

alter table public.tt_periods enable row level security;
alter table public.tt_slots enable row level security;
alter table public.tt_teachers enable row level security;
revoke all on public.tt_periods, public.tt_slots, public.tt_teachers from anon, authenticated;
grant select on public.tt_periods, public.tt_slots, public.tt_teachers to authenticated;

create policy "staff read tt periods" on public.tt_periods for select to authenticated using ((select private.is_staff()));
create policy "staff read tt slots" on public.tt_slots for select to authenticated using ((select private.is_staff()));
create policy "staff read tt teachers" on public.tt_teachers for select to authenticated using ((select private.is_staff()));
create policy "staff only: tt periods" on public.tt_periods as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff only: tt slots" on public.tt_slots as restrictive for select to authenticated using ((select private.is_staff()));
create policy "staff only: tt teachers" on public.tt_teachers as restrictive for select to authenticated using ((select private.is_staff()));

create trigger zz_readonly_guard before insert or update or delete on public.tt_periods for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.tt_slots for each statement execute function private.readonly_guard();
create trigger zz_readonly_guard before insert or update or delete on public.tt_teachers for each statement execute function private.readonly_guard();

-- confirmed names → teacher_subjects (only the rows this feature owns: subject_code 'tt:%')
create or replace function private.tt_sync(p_year int, p_term int) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from public.teacher_subjects where year = p_year and term = p_term and subject_code like 'tt:%';
  insert into public.teacher_subjects (year, term, grade, room, subject_code, subject_name, staff_email, staff_name)
  select distinct s.year, s.term, s.grade, s.room, 'tt:' || s.subject, s.subject, lower(p.email), coalesce(p.name, '')
    from public.tt_slots s
    join public.tt_teachers m on m.year = s.year and m.term = s.term and m.name = s.teacher and m.confirmed and m.user_id is not null
    join public.profiles p on p.id = m.user_id
   where s.year = p_year and s.term = p_term and s.kind = 'class' and s.subject is not null and p.email is not null
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function private.tt_sync(int, int) from public, anon, authenticated;

-- admin confirms / changes / clears the account behind one printed name
create or replace function public.tt_teacher_set(p_year int, p_term int, p_name text, p_user uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role text; v_who text; v_old uuid; v_me text; n int;
begin
  if auth.uid() is null or not coalesce(private.is_admin(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  select user_id into v_old from public.tt_teachers where year = p_year and term = p_term and name = p_name for update;
  if not found then raise exception 'ไม่พบชื่อนี้ในตารางสอน' using errcode = 'P0002'; end if;
  if p_user is not null then
    select role, trim(coalesce(name, '') || ' · ' || coalesce(email, '')) into v_role, v_who from public.profiles where id = p_user;
    if v_role is null or v_role in ('pending', 'parent', 'security') then
      raise exception 'บัญชีนี้ไม่ใช่บุคลากร' using errcode = '22023';
    end if;
  end if;
  select name into v_me from public.profiles where id = auth.uid();
  update public.tt_teachers set user_id = p_user, confirmed = p_user is not null, by_name = v_me, at = now()
   where year = p_year and term = p_term and name = p_name;
  n := private.tt_sync(p_year, p_term);
  insert into public.registry_history (student_id, action, detail)
  values (null, 'ตารางสอน · จับคู่ชื่อครู',
          'ชื่อในตาราง "' || p_name || '" → ' || coalesce(v_who, 'ยังไม่จับคู่') || ' (ภาคเรียน ' || p_term || '/' || p_year || ')');
  return jsonb_build_object('ok', true, 'subjects', n);
end $$;
revoke all on function public.tt_teacher_set(int, int, text, uuid) from public, anon;
grant execute on function public.tt_teacher_set(int, int, text, uuid) to authenticated;
