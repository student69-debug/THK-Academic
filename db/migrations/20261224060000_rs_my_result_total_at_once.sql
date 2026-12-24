-- owner, 24 Dec 2026: the teacher sees the TOTAL as soon as the work is scored; per-item scores + notes still wait for ประกาศผล
create or replace function public.rs_my_result(p_term text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when w.id is null then null else jsonb_build_object(
    'scored', exists (select 1 from public.rs_scores s where s.work_id = w.id),
    'published', t.published_at is not null,
    'avg', (select round(avg(s.total), 2) from public.rs_scores s where s.work_id = w.id)) || case when t.published_at is null then '{}'::jsonb else jsonb_build_object(
    'judges', (select count(*) from public.rs_scores s where s.work_id = w.id),
    'items', (select jsonb_object_agg(r->>'id', (select round(avg((s.items->>(r->>'id'))::numeric), 2) from public.rs_scores s where s.work_id = w.id))
                from jsonb_array_elements(t.rubric) r),
    'notes', (select jsonb_agg(s.note) from public.rs_scores s where s.work_id = w.id and s.note is not null)) end end
    from public.rs_terms t left join public.rs_works w on w.term = t.term and w.user_id = auth.uid()
   where t.term = p_term and coalesce(private.is_staff(), false) $$;
revoke all on function public.rs_my_result(text) from public, anon;
grant execute on function public.rs_my_result(text) to authenticated;
update public.help_faq set answer = replace(answer, 'ครูเห็นคะแนนของตัวเอง (รวมและรายข้อ พร้อมข้อเสนอแนะ) ในแท็บ ส่งงานวิจัย หลังผู้ดูแลกด "ประกาศผล" และจะได้รับแจ้งเตือน', 'ครูเห็นคะแนนรวมและระดับคุณภาพของตัวเองในแท็บ ส่งงานวิจัย ทันทีที่ตรวจเสร็จ (ผู้ตรวจยังแก้ได้จนประกาศผล) · คะแนนรายข้อและข้อเสนอแนะเห็นหลังผู้ดูแลกด "ประกาศผล" และจะได้รับแจ้งเตือน') where id = 498;
update public.help_faq set answer = replace(answer, 'ครูเห็นคะแนนเมื่อผู้ดูแลประกาศผล', 'ครูเห็นคะแนนรวมทันทีที่ตรวจเสร็จ รายข้อและข้อเสนอแนะเห็นเมื่อผู้ดูแลประกาศผล') where question like 'ส่งงานวิจัยในชั้นเรียนแล้ว งานไปอยู่ไหน%';
