-- acad-news files: read only files the news still lists (was: any file under a news id the caller may read).
-- Same rule as public.acad_file_read; acad_news RLS (staff / own grade) still applies inside the subquery.
-- Rollback: recreate the policy without the "n.files @>" line.
drop policy if exists "acad news read" on storage.objects;
create policy "acad news read" on storage.objects for select to authenticated
  using (bucket_id = 'acad-news' and exists (
    select 1 from public.acad_news n
    where n.id = private.as_uuid(split_part(objects.name, '/', 1))
      and n.files @> jsonb_build_array(jsonb_build_object('path', objects.name))));
