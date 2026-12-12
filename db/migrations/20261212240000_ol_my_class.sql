-- TK Online Classroom for students (owner, 12 Dec 2026: "ต้องไปแสดงในหน้าต่างของนักเรียนด้วย" → students sign in to THK-Academic
-- with the same account as Student Life). A student / parent account (role parent) gets ONLY the link of its own linked child's class.
create or replace function public.ol_my_class()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce((select role from public.profiles where id = auth.uid()), '') <> 'parent' then
    raise exception 'สำหรับบัญชีนักเรียน' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('name', coalesce(s.first_name, ''), 'g', s.grade, 'r', s.room, 'url', o.url) order by s.grade, s.room)
    from public.parent_links pl
    join public.students s on s.id = pl.student_id and s.status = 'studying'
    left join public.ol_rooms o on o.grade = s.grade and o.room = s.room
    where pl.user_id = auth.uid()), '[]');
end $$;
revoke all on function public.ol_my_class() from public, anon;
grant execute on function public.ol_my_class() to authenticated;
