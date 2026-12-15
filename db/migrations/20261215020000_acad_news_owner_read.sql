-- acad-news read: also the uploader's own file (a delete through the Storage API must first SEE the row,
-- so after 20261215010000 an editor could not take back files of a news that failed to save).
-- Others still read only files the news lists, under acad_news RLS.
drop policy if exists "acad news read" on storage.objects;
create policy "acad news read" on storage.objects for select to authenticated
  using (bucket_id = 'acad-news' and (
    owner = (select auth.uid())
    or exists (select 1 from public.acad_news n
               where n.id = private.as_uuid(split_part(objects.name, '/', 1))
                 and n.files @> jsonb_build_array(jsonb_build_object('path', objects.name)))));
