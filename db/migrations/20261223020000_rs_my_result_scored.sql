-- rs_my_result: always tells the teacher whether a judge has started (so the form locks), result fields only after publish
create or replace function public.rs_my_result(p_term text) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when w.id is null then null else jsonb_build_object(
    'scored', exists (select 1 from public.rs_scores s where s.work_id = w.id),
    'published', t.published_at is not null) || case when t.published_at is null then '{}'::jsonb else jsonb_build_object(
    'avg', (select round(avg(s.total), 2) from public.rs_scores s where s.work_id = w.id),
    'judges', (select count(*) from public.rs_scores s where s.work_id = w.id),
    'items', (select jsonb_object_agg(r->>'id', (select round(avg((s.items->>(r->>'id'))::numeric), 2) from public.rs_scores s where s.work_id = w.id))
                from jsonb_array_elements(t.rubric) r),
    'notes', (select jsonb_agg(s.note) from public.rs_scores s where s.work_id = w.id and s.note is not null)) end end
    from public.rs_terms t left join public.rs_works w on w.term = t.term and w.user_id = auth.uid()
   where t.term = p_term and coalesce(private.is_staff(), false) $$;
