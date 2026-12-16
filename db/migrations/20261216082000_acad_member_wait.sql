-- สมาชิกวิชาการ waiting list (owner, 16 Dec 2026: "ถ้าลงทะเบียนอยากให้อัพเดทแบบอัตโนมัติได้เลย"):
-- names from the list that had no account are kept as hashes only; when such a person's account is approved
-- (or its name is set / corrected) the account becomes a member by itself and leaves the waiting list.

-- same normalisation the seeding used: no spaces / zero-width spaces, ำ and แ tidied, leading titles removed
create or replace function private.acad_name_hash(p text) returns text
language sql immutable set search_path = '' as $$
  select md5(regexp_replace(replace(replace(regexp_replace(coalesce(p, ''), '[\s​]+', '', 'g'), 'ํา', 'ำ'), 'เเ', 'แ'),
    '^(ว่าที่ร้อยตรีหญิง|ว่าที่ร้อยตรี|ว่าที่ร\.ต\.หญิง|ว่าที่ร\.ต\.|พันจ่าอากาศตรี|นางสาว|นาง|นาย|ดร\.|ครู)+', '')) $$;
revoke all on function private.acad_name_hash(text) from public, anon, authenticated;

create table if not exists private.acad_member_wait (h text primary key, note text, at timestamptz not null default now());
alter table private.acad_member_wait enable row level security;
revoke all on private.acad_member_wait from public, anon, authenticated;

insert into private.acad_member_wait (h, note) values
  ('77d24874440a911bc348acfa5d28120f', 'รายชื่อกลุ่มบริหารวิชาการ 17 พ.ย. 69 ลำดับ 2'),
  ('7904b5a9bfc708c407da342d177b5624', 'ลำดับ 4'),
  ('c37aa79191437a94b1be24bd89e2e6af', 'ลำดับ 68'),
  ('fa3d21fdac7be551bf6624c9291b1ff8', 'ลำดับ 72'),
  ('222ca2e9c713a0ca60df9272ea27fd27', 'ลำดับ 78'),
  ('52a36199f58fa8b2fd1fe5748b260e8d', 'ลำดับ 79'),
  ('c11944c1b71362500090303a3961f91a', 'ลำดับ 80')
on conflict (h) do nothing;

-- runs on Student Life's profiles: never blocks a sign-up / approval (errors swallowed)
create or replace function private.acad_member_auto() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_h text;
begin
  if new.role in ('pending', 'parent', 'security') or coalesce(btrim(new.name), '') = '' then return new; end if;
  begin
    v_h := private.acad_name_hash(new.name);
    delete from private.acad_member_wait where h = v_h;
    if found then
      insert into public.acad_members (user_id, by_name) values (new.id, 'ระบบ (รายชื่อสมาชิกวิชาการที่รอลงทะเบียน)') on conflict do nothing;
      insert into public.acad_history (menu, by_user, by_name, action, detail)
      values ('news', null, 'ระบบ (อัตโนมัติ)', 'เพิ่มสมาชิกวิชาการ', coalesce(new.name, '') || ' · ลงทะเบียนแล้ว ตรงกับรายชื่อกลุ่มบริหารวิชาการ');
    end if;
  exception when others then
    raise warning 'acad_member_auto: %', sqlerrm;
  end;
  return new;
end $$;
revoke all on function private.acad_member_auto() from public, anon, authenticated;

drop trigger if exists acad_member_auto on public.profiles;
create trigger acad_member_auto after insert or update of role, name on public.profiles
  for each row execute function private.acad_member_auto();

-- acad_member_wait_count: how many names still wait (shown on the members card, admins only)
create or replace function public.acad_member_wait_count() returns int
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(private.acad_admin(), false) then raise exception 'เฉพาะผู้ดูแล TK-Academic' using errcode = '42501'; end if;
  return (select count(*)::int from private.acad_member_wait);
end $$;
revoke all on function public.acad_member_wait_count() from public, anon;
grant execute on function public.acad_member_wait_count() to authenticated;

-- help_faq_acad_member_auto
insert into public.help_faq (question, answer, keywords, active) values
('ครูในรายชื่อกลุ่มบริหารวิชาการที่ยังไม่ลงทะเบียน จะเป็นสมาชิกวิชาการอัตโนมัติไหม',
 'ได้ TK-Academic เก็บรายชื่อคนที่ยังไม่มีบัญชีไว้ (แสดงจำนวนที่ ข่าวสารและประกาศ → แท็บ ผู้ลงข่าว / สมาชิกวิชาการ "รอลงทะเบียน n คน") เมื่อครูคนนั้นลงทะเบียนและผู้ดูแลอนุมัติบัญชีแล้ว ระบบเพิ่มเป็นสมาชิกวิชาการให้เองทันที และบันทึกในประวัติ · ถ้าชื่อในบัญชีสะกดต่างจากรายชื่อ ระบบจะไม่รู้ ให้ผู้ดูแลติ๊กเองในแท็บเดียวกัน',
 array['สมาชิกวิชาการ','อัตโนมัติ','ยังไม่ลงทะเบียน','ลงทะเบียนทีหลัง','รอลงทะเบียน','ครูใหม่'], true);
