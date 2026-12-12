-- THK-Academic files live in Google Drive only (owner, 12 Dec 2026: "เอกสาร และรูปเอาไปไว้ใน google drive … ถ้าเก็บไว้ supabase จะหนักมาก", chose 1).
-- Buckets sv-photos and lesson-plans are now only a short stop: the page uploads (storage RLS checks the right), saves the record,
-- then edge function acad-drive copies the file into Drive through THK-Academic's OWN Apps Script (not Student Life's) and removes
-- the bucket copy. Opening a file = acad-drive 'get': public.acad_file_read() (invoker, the caller's RLS) decides, then the file
-- comes from Drive (or from the bucket while it is still there). Until the Apps Script is set up (private.acad_drive_config.script_url
-- null) nothing moves and everything works from the bucket as before.

create table private.acad_drive_config (
  id int primary key default 1 check (id = 1),
  script_url text,
  secret text not null
);
alter table private.acad_drive_config enable row level security;
revoke all on private.acad_drive_config from public, anon, authenticated;
insert into private.acad_drive_config (id, script_url, secret) values (1, null, encode(extensions.gen_random_bytes(32), 'hex'));

create table private.acad_drive_files (
  bucket text not null check (bucket in ('sv-photos', 'lesson-plans')),
  path text not null,
  file_id text not null,
  drive_path text,
  owner uuid,
  mime text,
  size bigint,
  created_at timestamptz not null default now(),
  primary key (bucket, path)
);
alter table private.acad_drive_files enable row level security;
revoke all on private.acad_drive_files from public, anon, authenticated;
create index acad_drive_files_owner on private.acad_drive_files (owner, created_at);

-- a file the user uploaded: still in the bucket, or already moved to Drive
create or replace function private.acad_file_owned(p_bucket text, p_path text, p_uid uuid)
 returns boolean language sql stable security definer set search_path to ''
as $function$
  select exists (select 1 from storage.objects o where o.bucket_id = p_bucket and o.name = p_path and o.owner = p_uid)
      or exists (select 1 from private.acad_drive_files d where d.bucket = p_bucket and d.path = p_path and d.owner = p_uid)
$function$;
revoke all on function private.acad_file_owned(text, text, uuid) from public, anon, authenticated;

-- may the caller open this file? INVOKER: the record must be readable under the caller's own RLS and must list the file
create or replace function public.acad_file_read(p_bucket text, p_path text)
 returns boolean language sql stable security invoker set search_path to ''
as $function$
  select case p_bucket
    when 'sv-photos' then exists (select 1 from public.sv_room_checks c where c.id = private.as_uuid(split_part(p_path, '/', 1))
                                   and (p_path = any (c.photos) or p_path = any (coalesce(c.fixed_photos, '{}'))))
    when 'lesson-plans' then exists (select 1 from public.lp_plans pl where pl.id = private.as_uuid(split_part(p_path, '/', 1))
                                   and pl.files @> jsonb_build_array(jsonb_build_object('path', p_path)))
    else false end
$function$;
revoke all on function public.acad_file_read(text, text) from public, anon;
grant execute on function public.acad_file_read(text, text) to authenticated;

-- service role only (edge function acad-drive)
create or replace function public.acad_drive_cfg()
 returns table (script_url text, secret text) language sql stable security definer set search_path to ''
as $function$ select c.script_url, c.secret from private.acad_drive_config c where c.id = 1 $function$;
create or replace function public.acad_drive_find(p_bucket text, p_path text)
 returns table (file_id text, mime text) language sql stable security definer set search_path to ''
as $function$ select d.file_id, d.mime from private.acad_drive_files d where d.bucket = p_bucket and d.path = p_path $function$;
create or replace function public.acad_drive_done(p_bucket text, p_path text, p_file_id text, p_drive_path text, p_owner uuid, p_mime text, p_size bigint)
 returns void language sql security definer set search_path to ''
as $function$
  insert into private.acad_drive_files (bucket, path, file_id, drive_path, owner, mime, size)
  values (p_bucket, p_path, p_file_id, p_drive_path, p_owner, p_mime, p_size)
  on conflict (bucket, path) do update set file_id = excluded.file_id, drive_path = excluded.drive_path, mime = excluded.mime, size = excluded.size
$function$;
-- leftovers (the page closed before the move, a failed copy): files still in the two buckets for more than 2 minutes
create or replace function public.acad_drive_take(p_secret text)
 returns table (bucket text, path text, owner uuid) language sql stable security definer set search_path to ''
as $function$
  select o.bucket_id, o.name, o.owner from storage.objects o
   where o.bucket_id in ('sv-photos', 'lesson-plans') and o.created_at < now() - interval '2 minutes'
     and exists (select 1 from private.acad_drive_config c where c.id = 1 and c.secret = p_secret and c.script_url is not null)
   order by o.created_at limit 10
$function$;
create or replace function public.acad_drive_owner(p_bucket text, p_path text)
 returns uuid language sql stable security definer set search_path to ''
as $function$ select o.owner from storage.objects o where o.bucket_id = p_bucket and o.name = p_path $function$;
revoke all on function public.acad_drive_owner(text, text) from public, anon, authenticated;
grant execute on function public.acad_drive_owner(text, text) to service_role;
revoke all on function public.acad_drive_cfg() from public, anon, authenticated;
revoke all on function public.acad_drive_find(text, text) from public, anon, authenticated;
revoke all on function public.acad_drive_done(text, text, text, text, uuid, text, bigint) from public, anon, authenticated;
revoke all on function public.acad_drive_take(text) from public, anon, authenticated;
grant execute on function public.acad_drive_cfg(), public.acad_drive_find(text, text), public.acad_drive_done(text, text, text, text, uuid, text, bigint), public.acad_drive_take(text) to service_role;

-- the record checks accept a file that already moved to Drive; the daily upload caps count moved files too
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.lp_save'::regproc);
  n := replace(d, 'not exists (select 1 from storage.objects o where o.bucket_id = ''lesson-plans'' and o.name = f->>''path'' and o.owner = v_me)',
                  'not private.acad_file_owned(''lesson-plans'', f->>''path'', v_me)');
  if n = d then raise exception 'lp_save patch did not apply'; end if; execute n;

  d := pg_get_functiondef('public.sv_room_photos'::regproc);
  n := replace(d, 'not exists (select 1 from storage.objects o where o.bucket_id = ''sv-photos'' and o.name = u and o.owner = auth.uid())',
                  'not private.acad_file_owned(''sv-photos'', u, auth.uid())');
  if n = d then raise exception 'sv_room_photos patch did not apply'; end if; execute n;

  d := pg_get_functiondef('public.sv_room_fix'::regproc);
  n := replace(d, 'not exists (select 1 from storage.objects o where o.bucket_id = ''sv-photos'' and o.name = u and o.owner = auth.uid())',
                  'not private.acad_file_owned(''sv-photos'', u, auth.uid())');
  if n = d then raise exception 'sv_room_fix patch did not apply'; end if; execute n;

  d := pg_get_functiondef('private.lp_upload_ok'::regproc);
  n := replace(d, '(select count(*) from storage.objects o where o.bucket_id = ''lesson-plans'' and o.owner = auth.uid() and o.created_at > now() - interval ''1 day'')',
                  '((select count(*) from storage.objects o where o.bucket_id = ''lesson-plans'' and o.owner = auth.uid() and o.created_at > now() - interval ''1 day'') + (select count(*) from private.acad_drive_files x where x.bucket = ''lesson-plans'' and x.owner = auth.uid() and x.created_at > now() - interval ''1 day''))');
  if n = d then raise exception 'lp_upload_ok patch did not apply'; end if; execute n;

  d := pg_get_functiondef('private.sv_upload_ok'::regproc);
  n := replace(d, '(select count(*) from storage.objects o where o.bucket_id = ''sv-photos'' and o.owner = auth.uid() and o.created_at > now() - interval ''1 day'')',
                  '((select count(*) from storage.objects o where o.bucket_id = ''sv-photos'' and o.owner = auth.uid() and o.created_at > now() - interval ''1 day'') + (select count(*) from private.acad_drive_files x where x.bucket = ''sv-photos'' and x.owner = auth.uid() and x.created_at > now() - interval ''1 day''))');
  if n = d then raise exception 'sv_upload_ok patch did not apply'; end if; execute n;
end $$;

-- bug fix: the lesson-plan read policy compared lp_plans.name (the teacher's name) instead of the file name, so nobody could open a PDF
drop policy if exists "lesson plans read" on storage.objects;
create policy "lesson plans read" on storage.objects for select to authenticated
  using (bucket_id = 'lesson-plans' and exists (select 1 from public.lp_plans pl where pl.id = private.as_uuid(split_part(objects.name, '/', 1))));

-- every 10 minutes: move leftovers (only when something is waiting and the Apps Script is set up)
create or replace function private.acad_drive_kick()
 returns void language plpgsql security definer set search_path to ''
as $function$
declare c record; v_url text;
begin
  select * into c from private.acad_drive_config where id = 1;
  if c.script_url is null or not exists (select 1 from storage.objects o where o.bucket_id in ('sv-photos', 'lesson-plans') and o.created_at < now() - interval '2 minutes') then return; end if;
  select replace(p.fn_url, '/push-send', '/acad-drive') into v_url from private.push_config p limit 1;
  if v_url is null then return; end if;
  perform net.http_post(url := v_url, body := '{}'::jsonb, headers := jsonb_build_object('Content-Type', 'application/json', 'x-acad-secret', c.secret), timeout_milliseconds := 120000);
end $function$;
revoke all on function private.acad_drive_kick() from public, anon, authenticated;
select cron.schedule('acad-drive-sweep', '*/10 * * * *', $$select private.acad_drive_kick()$$);
