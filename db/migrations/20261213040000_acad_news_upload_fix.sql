-- fix: the acad-news upload policy counted storage.objects inside a storage.objects policy → "infinite recursion detected in policy"
-- (42P17; storage showed "The database schema is invalid or incompatible"). The count moves into a definer helper like lp_upload_ok.
create or replace function private.acad_news_upload_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.acad_editor() and p_name ~ '^[0-9a-f-]{36}/[a-z0-9-]{1,40}\.(jpg|pdf)$'
     and (select count(*) from storage.objects o where o.bucket_id = 'acad-news' and o.owner = auth.uid() and o.created_at > now() - interval '1 day')
       + (select count(*) from private.acad_drive_files x where x.bucket = 'acad-news' and x.owner = auth.uid() and x.created_at > now() - interval '1 day') < 60
$$;
revoke all on function private.acad_news_upload_ok(text) from public, anon;
grant execute on function private.acad_news_upload_ok(text) to authenticated;
drop policy if exists "acad news upload" on storage.objects;
create policy "acad news upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'acad-news' and private.acad_news_upload_ok(name));
