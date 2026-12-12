-- THK-Academic: TK Online Classroom (owner, 12 Dec 2026) = LINE group link of every classroom, staff only.
-- Edit = THK-Academic admin or a homeroom teacher of that room (teacher_rooms). Links must start https://line.me/.

create table public.ol_rooms (
  grade int not null check (grade between 1 and 6),
  room int not null check (room between 1 and 60),
  url text not null check (length(url) <= 300 and url ~ '^https://line\.me/[A-Za-z0-9/_.~?=&%+-]+$'),
  by_user uuid,
  by_name text,
  updated_at timestamptz not null default now(),
  primary key (grade, room)
);
alter table public.ol_rooms enable row level security;
revoke all on public.ol_rooms from anon, authenticated;
grant select on public.ol_rooms to authenticated;
create policy "staff read class links" on public.ol_rooms for select to authenticated using ((select private.is_staff()));
create policy "app access: staff" on public.ol_rooms as restrictive for all to authenticated using ((select coalesce(private.is_staff(), false)));
create trigger zz_readonly_guard before insert or update or delete on public.ol_rooms for each statement execute function private.readonly_guard();

alter table public.acad_history drop constraint acad_history_menu_check;
alter table public.acad_history add constraint acad_history_menu_check check (menu = any (array['sv','lp','tt','sub','admins','ol']));

-- every class that has studying students + its link + homeroom names
create or replace function public.ol_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('g', c.grade, 'r', c.room, 'url', o.url, 'by', o.by_name, 'at', o.updated_at,
      'adv', (select coalesce(jsonb_agg(p.name order by p.name), '[]') from public.teacher_rooms t join public.profiles p on p.id = t.user_id
              where t.grade = c.grade and t.room = c.room and p.role not in ('pending', 'parent', 'security')))
      order by c.grade, c.room)
    from (select distinct grade, room from public.students where status = 'studying' and grade between 1 and 6) c
    left join public.ol_rooms o on o.grade = c.grade and o.room = c.room), '[]');
end $$;

create or replace function public.ol_set(p_grade int, p_room int, p_url text)
returns void language plpgsql security definer set search_path = '' as $$
declare u text := btrim(coalesce(p_url, '')); had boolean;
begin
  if not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  if not (private.acad_admin() or exists (select 1 from public.teacher_rooms where user_id = auth.uid() and grade = p_grade and room = p_room)) then
    raise exception 'แก้ลิงก์ได้เฉพาะครูที่ปรึกษาของห้องนี้ หรือผู้ดูแล THK-Academic' using errcode = '42501';
  end if;
  if not exists (select 1 from public.students where status = 'studying' and grade = p_grade and room = p_room) then
    raise exception 'ไม่พบห้อง ม.%/%', p_grade, p_room;
  end if;
  select true into had from public.ol_rooms where grade = p_grade and room = p_room;
  if u = '' then
    delete from public.ol_rooms where grade = p_grade and room = p_room;
    if had then perform private.acad_log('ol', 'ลบลิงก์', 'ม.' || p_grade || '/' || p_room); end if;
    return;
  end if;
  if length(u) > 300 or u !~ '^https://line\.me/[A-Za-z0-9/_.~?=&%+-]+$' then
    raise exception 'ลิงก์ต้องขึ้นต้นด้วย https://line.me/ (คัดลอกจากการเชิญเข้ากลุ่มใน LINE)';
  end if;
  insert into public.ol_rooms (grade, room, url, by_user, by_name, updated_at)
  values (p_grade, p_room, u, auth.uid(), private.acad_name(auth.uid()), now())
  on conflict (grade, room) do update set url = excluded.url, by_user = excluded.by_user, by_name = excluded.by_name, updated_at = now();
  perform private.acad_log('ol', case when had then 'แก้ลิงก์' else 'เพิ่มลิงก์' end, 'ม.' || p_grade || '/' || p_room);
end $$;

revoke all on function public.ol_list() from public, anon;
revoke all on function public.ol_set(int, int, text) from public, anon;
grant execute on function public.ol_list() to authenticated;
grant execute on function public.ol_set(int, int, text) to authenticated;
