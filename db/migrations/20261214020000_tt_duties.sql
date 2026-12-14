-- ตารางสอน: non-class cells of the printed TEACHER timetable (owner, 14 Dec 2026: "ผมอยากให้ขึ้นเหมือนรูปที่ 1 ในหน้าตารางครู", chose ก).
-- One row per teacher (printed short name, like tt_slots.teacher) × day × period: โฮมรูม, วิชาการ, กิจการนักเรียน, ลส.นน., ประชุมระดับ,
-- ชุมนุม, PLC, เลือกเสรี, มธ., J/C … Class periods stay in tt_slots. Staff read; data is loaded by the owner (private/tt_duties_load.sql).
create table if not exists public.tt_duties (
  year int not null,
  term int not null check (term between 1 and 3),
  teacher text not null check (char_length(teacher) between 1 and 120),
  day int not null check (day between 1 and 5),
  period int not null check (period between 0 and 15),
  label text not null check (char_length(label) between 1 and 60),
  place text check (place is null or char_length(place) <= 30),
  primary key (year, term, teacher, day, period)
);
alter table public.tt_duties enable row level security;
revoke all on public.tt_duties from anon, authenticated;
grant select on public.tt_duties to authenticated;
drop policy if exists "staff read tt_duties" on public.tt_duties;
create policy "staff read tt_duties" on public.tt_duties for select to authenticated using ((select private.is_staff()));
drop policy if exists "staff only: tt_duties" on public.tt_duties;
create policy "staff only: tt_duties" on public.tt_duties as restrictive for select to authenticated using ((select coalesce(private.is_staff(), false)));
drop trigger if exists zz_readonly_guard on public.tt_duties;
create trigger zz_readonly_guard before insert or update or delete on public.tt_duties for each statement execute function private.readonly_guard();
