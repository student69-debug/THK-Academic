-- ตารางสอนตามครู shows activities too (owner, 12 Dec 2026: "อยากให้เห็นหมดว่าสอนอะไรบ้าง ไม่ว่าจะลูกเสือ, ชุมนุม").
-- Activity slots in tt_slots carry no teacher, so the page adds the homeroom class's activities; teacher_rooms is
-- readable only by its owner / admin, so this returns the homerooms of one printed name (confirmed match only).
create or replace function public.tt_teacher_homerooms(p_year int, p_term int, p_name text)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct tr.grade || '/' || tr.room), '{}')
  from public.tt_teachers t join public.teacher_rooms tr on tr.user_id = t.user_id
  where coalesce(private.is_staff(), false) and t.year = p_year and t.term = p_term and t.name = p_name and t.confirmed
$$;
revoke all on function public.tt_teacher_homerooms(int, int, text) from public, anon;
grant execute on function public.tt_teacher_homerooms(int, int, text) to authenticated;
