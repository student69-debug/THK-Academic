-- lesson-plans read: only files the plan still lists (same rule as acad_file_read and acad-news since 20261215010000),
-- or the uploader's own file (a Storage API delete must first SEE the row, so a teacher can take back an unsaved upload).
-- lp_plans RLS (own / checker of the dept / admin / executive) still runs inside the subquery as the caller.
-- Rollback: recreate the policy from 20261212220000_acad_drive.sql (plan exists only).
drop policy if exists "lesson plans read" on storage.objects;
create policy "lesson plans read" on storage.objects for select to authenticated
  using (bucket_id = 'lesson-plans' and (
    owner = (select auth.uid())
    or exists (select 1 from public.lp_plans pl
               where pl.id = private.as_uuid(split_part(objects.name, '/', 1))
                 and pl.files @> jsonb_build_array(jsonb_build_object('path', objects.name)))));
