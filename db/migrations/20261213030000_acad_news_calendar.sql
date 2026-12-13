-- THK-Academic ข่าวสารและประกาศ + ปฏิทิน (owner, 13 Dec 2026: the deputy director's home-page picture, "ทำข่าวสารและประกาศกับปฏิทินต่อเลย",
-- posters = "ข" THK-Academic admins + people the admin ticks as ผู้ลงข่าว / ปฏิทิน). Readers = staff only. Delete = gone (logged in acad_history).
-- Attachments (JPEG images / PDF) in bucket acad-news, a short stop: acad-drive moves them to Drive like sv-photos / lesson-plans.

-- who may post
create table public.acad_editors (
  user_id uuid primary key references auth.users(id) on delete cascade,
  by_name text, at timestamptz not null default now()
);
alter table public.acad_editors enable row level security;
revoke all on public.acad_editors from anon, authenticated;
grant select on public.acad_editors to authenticated;
create policy "staff read acad_editors" on public.acad_editors for select to authenticated using ((select private.is_staff()));
create policy "staff only" on public.acad_editors as restrictive for select to authenticated using ((select private.is_staff()));
create trigger zz_readonly_guard before insert or update or delete on public.acad_editors for each statement execute function private.readonly_guard();

create or replace function private.acad_editor() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_staff(), false) and (private.acad_admin() or exists (select 1 from public.acad_editors e where e.user_id = auth.uid()))
$$;
revoke all on function private.acad_editor() from public, anon;
grant execute on function private.acad_editor() to authenticated;   -- storage policies call it as the caller

create table public.acad_news (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 150),
  body text not null default '' check (length(body) <= 5000),
  pinned boolean not null default false,
  files jsonb not null default '[]' check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 5),
  by_user uuid, by_name text,
  at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index acad_news_at on public.acad_news (pinned desc, at desc);
create table public.acad_events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 150),
  start_date date not null, end_date date not null check (end_date >= start_date and end_date - start_date <= 366),
  start_time time, end_time time,
  place text check (length(place) <= 150),
  kind text not null default 'other' check (kind in ('exam', 'activity', 'meeting', 'holiday', 'other')),
  detail text check (length(detail) <= 2000),
  by_user uuid, by_name text,
  at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index acad_events_dates on public.acad_events (start_date, end_date);
do $$
declare t text;
begin
  foreach t in array array['acad_news', 'acad_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy "staff read %s" on public.%I for select to authenticated using ((select private.is_staff()))', t, t);
    execute format('create policy "staff only" on public.%I as restrictive for select to authenticated using ((select private.is_staff()))', t);
    execute format('create trigger zz_readonly_guard before insert or update or delete on public.%I for each statement execute function private.readonly_guard()', t);
  end loop;
end $$;

alter table public.acad_history drop constraint acad_history_menu_check;
alter table public.acad_history add constraint acad_history_menu_check check (menu = any (array['sv','lp','tt','sub','admins','ol','home','news','cal']));

-- admin ticks who may post
create or replace function public.acad_editor_set(p_user uuid, p_on boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if not private.acad_admin() then raise exception 'เฉพาะผู้ดูแล THK-Academic' using errcode = '42501'; end if;
  select name into v_name from public.profiles where id = p_user and role not in ('pending', 'parent', 'security');
  if not found then raise exception 'ไม่พบบัญชีครูนี้' using errcode = '22023'; end if;
  if p_on then
    insert into public.acad_editors (user_id, by_name) values (p_user, private.acad_name(auth.uid())) on conflict (user_id) do nothing;
    perform private.acad_log('news', 'ให้สิทธิ์ผู้ลงข่าว / ปฏิทิน', coalesce(v_name, ''));
  else
    delete from public.acad_editors where user_id = p_user;
    perform private.acad_log('news', 'เอาสิทธิ์ผู้ลงข่าว / ปฏิทินออก', coalesce(v_name, ''));
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- p: {id?, title, body, pinned, files:[{path,name,type}], notify}; the page makes the id first so files can go into <id>/ before saving
create or replace function public.acad_news_save(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := private.as_uuid(p->>'id');
  v_title text := btrim(coalesce(p->>'title', ''));
  v_files jsonb := coalesce(p->'files', '[]');
  v_new boolean;
  f jsonb;
begin
  if not private.acad_editor() then raise exception 'เฉพาะผู้ลงข่าว / ปฏิทิน' using errcode = '42501'; end if;
  if v_id is null then raise exception 'ไม่มีรหัสข่าว' using errcode = '22023'; end if;
  if v_title = '' or length(v_title) > 150 then raise exception 'หัวข้อ 1–150 ตัวอักษร' using errcode = '22023'; end if;
  if jsonb_typeof(v_files) <> 'array' or jsonb_array_length(v_files) > 5 then raise exception 'แนบได้ไม่เกิน 5 ไฟล์' using errcode = '22023'; end if;
  for f in select * from jsonb_array_elements(v_files) loop
    if coalesce(f->>'path', '') !~ ('^' || v_id::text || '/[a-z0-9-]{1,40}\.(jpg|pdf)$') or length(coalesce(f->>'name', '')) not between 1 and 120 then
      raise exception 'ไฟล์แนบไม่ถูกต้อง' using errcode = '22023'; end if;
    -- a new file must be one the caller uploaded (bucket or already moved to Drive); a file kept from before is fine
    if not exists (select 1 from public.acad_news n where n.id = v_id and n.files @> jsonb_build_array(jsonb_build_object('path', f->>'path')))
       and not private.acad_file_owned('acad-news', f->>'path', auth.uid()) then
      raise exception 'ไม่พบไฟล์แนบที่อัปโหลด' using errcode = '22023'; end if;
  end loop;
  v_new := not exists (select 1 from public.acad_news where id = v_id);
  insert into public.acad_news (id, title, body, pinned, files, by_user, by_name)
  values (v_id, v_title, left(coalesce(p->>'body', ''), 5000), coalesce((p->>'pinned')::boolean, false),
          (select coalesce(jsonb_agg(jsonb_build_object('path', e->>'path', 'name', e->>'name', 'type', case when e->>'path' like '%.pdf' then 'pdf' else 'image' end)), '[]') from jsonb_array_elements(v_files) e),
          auth.uid(), private.acad_name(auth.uid()))
  on conflict (id) do update set title = excluded.title, body = excluded.body, pinned = excluded.pinned, files = excluded.files, updated_at = now();
  perform private.acad_log('news', case when v_new then 'ลงข่าว' else 'แก้ข่าว' end, v_title, v_id::text);
  if v_new and coalesce((p->>'notify')::boolean, false) then
    perform private.push_notify(array(select id from public.profiles where role not in ('pending', 'parent', 'security')),
      'ข่าวสารและประกาศ: ' || left(v_title, 80), left(regexp_replace(coalesce(p->>'body', ''), '\s+', ' ', 'g'), 120),
      '#/news?id=' || v_id, 'news');
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.acad_news_delete(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_title text;
begin
  if not private.acad_editor() then raise exception 'เฉพาะผู้ลงข่าว / ปฏิทิน' using errcode = '42501'; end if;
  delete from public.acad_news where id = p_id returning title into v_title;
  if v_title is null then raise exception 'ไม่พบข่าวนี้' using errcode = '22023'; end if;
  perform private.acad_log('news', 'ลบข่าว', v_title, p_id::text);
  return jsonb_build_object('ok', true);
end $$;

-- p: {id?, title, start_date, end_date, start_time, end_time, place, kind, detail}
create or replace function public.acad_event_save(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := coalesce(private.as_uuid(p->>'id'), gen_random_uuid());
  v_title text := btrim(coalesce(p->>'title', ''));
  v_s date;
  v_e date;
  v_new boolean;
begin
  if not private.acad_editor() then raise exception 'เฉพาะผู้ลงข่าว / ปฏิทิน' using errcode = '42501'; end if;
  if v_title = '' or length(v_title) > 150 then raise exception 'ชื่อกิจกรรม 1–150 ตัวอักษร' using errcode = '22023'; end if;
  begin v_s := (p->>'start_date')::date; v_e := coalesce(nullif(p->>'end_date', '')::date, v_s);
  exception when others then raise exception 'วันที่ไม่ถูกต้อง' using errcode = '22023'; end;
  if v_s is null or v_e < v_s or v_e - v_s > 366 then raise exception 'วันที่ไม่ถูกต้อง' using errcode = '22023'; end if;
  v_new := not exists (select 1 from public.acad_events where id = v_id);
  insert into public.acad_events (id, title, start_date, end_date, start_time, end_time, place, kind, detail, by_user, by_name)
  values (v_id, v_title, v_s, v_e, nullif(p->>'start_time', '')::time, nullif(p->>'end_time', '')::time,
          nullif(left(btrim(coalesce(p->>'place', '')), 150), ''), coalesce(nullif(p->>'kind', ''), 'other'),
          nullif(left(btrim(coalesce(p->>'detail', '')), 2000), ''), auth.uid(), private.acad_name(auth.uid()))
  on conflict (id) do update set title = excluded.title, start_date = excluded.start_date, end_date = excluded.end_date,
    start_time = excluded.start_time, end_time = excluded.end_time, place = excluded.place, kind = excluded.kind,
    detail = excluded.detail, updated_at = now();
  perform private.acad_log('cal', case when v_new then 'เพิ่มกิจกรรม' else 'แก้กิจกรรม' end,
    v_title || ' · ' || to_char(v_s, 'DD/MM/') || (extract(year from v_s)::int + 543), v_id::text);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.acad_event_delete(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_title text;
begin
  if not private.acad_editor() then raise exception 'เฉพาะผู้ลงข่าว / ปฏิทิน' using errcode = '42501'; end if;
  delete from public.acad_events where id = p_id returning title into v_title;
  if v_title is null then raise exception 'ไม่พบกิจกรรมนี้' using errcode = '22023'; end if;
  perform private.acad_log('cal', 'ลบกิจกรรม', v_title, p_id::text);
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.acad_editor_set(uuid, boolean), public.acad_news_save(jsonb), public.acad_news_delete(uuid),
  public.acad_event_save(jsonb), public.acad_event_delete(uuid) from public, anon;
grant execute on function public.acad_editor_set(uuid, boolean), public.acad_news_save(jsonb), public.acad_news_delete(uuid),
  public.acad_event_save(jsonb), public.acad_event_delete(uuid) to authenticated;

-- bucket: editors upload into <news id>/, staff read files of news that exist, uploader deletes own unsaved file
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('acad-news', 'acad-news', false, 10485760, array['image/jpeg', 'application/pdf'])
on conflict (id) do nothing;
create policy "acad news upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'acad-news' and private.acad_editor() and name ~ '^[0-9a-f-]{36}/[a-z0-9-]{1,40}\.(jpg|pdf)$'
    and (select count(*) from storage.objects o where o.bucket_id = 'acad-news' and o.owner = auth.uid() and o.created_at > now() - interval '1 day') < 60);
create policy "acad news read" on storage.objects for select to authenticated
  using (bucket_id = 'acad-news' and exists (select 1 from public.acad_news n where n.id = private.as_uuid(split_part(objects.name, '/', 1))));
create policy "acad news delete" on storage.objects for delete to authenticated
  using (bucket_id = 'acad-news' and owner = auth.uid());

-- Drive: acad-drive moves the files (bucket list, record check, leftovers sweep) + folder ข่าวสารและประกาศ/<ปี>/<YYYY-MM>/
alter table private.acad_drive_files drop constraint acad_drive_files_bucket_check;
alter table private.acad_drive_files add constraint acad_drive_files_bucket_check check (bucket in ('sv-photos', 'lesson-plans', 'acad-news'));
create or replace function public.acad_file_read(p_bucket text, p_path text)
 returns boolean language sql stable security invoker set search_path to ''
as $function$
  select case p_bucket
    when 'sv-photos' then exists (select 1 from public.sv_room_checks c where c.id = private.as_uuid(split_part(p_path, '/', 1))
                                   and (p_path = any (c.photos) or p_path = any (coalesce(c.fixed_photos, '{}'))))
    when 'lesson-plans' then exists (select 1 from public.lp_plans pl where pl.id = private.as_uuid(split_part(p_path, '/', 1))
                                   and pl.files @> jsonb_build_array(jsonb_build_object('path', p_path)))
    when 'acad-news' then exists (select 1 from public.acad_news n where n.id = private.as_uuid(split_part(p_path, '/', 1))
                                   and n.files @> jsonb_build_array(jsonb_build_object('path', p_path)))
    else false end
$function$;
do $$
declare v_src text;
  v_new text;
  i int;
begin
  v_src := pg_get_functiondef('public.acad_drive_take'::regproc);
  v_new := replace(v_src, 'in (''sv-photos'', ''lesson-plans'')', 'in (''sv-photos'', ''lesson-plans'', ''acad-news'')');
  if v_new = v_src then raise exception 'acad_drive_take patch did not apply'; end if;
  execute v_new;
  v_src := pg_get_functiondef('private.acad_drive_kick'::regproc);
  v_new := replace(v_src, 'in (''sv-photos'', ''lesson-plans'')', 'in (''sv-photos'', ''lesson-plans'', ''acad-news'')');
  if v_new = v_src then raise exception 'acad_drive_kick patch did not apply'; end if;
  execute v_new;
  -- new branch before the last "end if;" of drive_sync_target
  v_src := pg_get_functiondef('public.drive_sync_target'::regproc);
  i := length(v_src) - strpos(reverse(v_src), reverse('end if;')) - length('end if;') + 2;
  if i < 2 or substr(v_src, i, 7) <> 'end if;' then raise exception 'drive_sync_target patch: end if not found'; end if;
  v_new := left(v_src, i - 1) || $b$elsif p_bucket = 'acad-news' then
    select n.at, (select e->>'name' from jsonb_array_elements(n.files) e where e->>'path' = p_path) fname into c from public.acad_news n where n.id::text = split_part(p_path, '/', 1);
    if not found then return; end if;
    return query select 'ข่าวสารและประกาศ', (extract(year from c.at at time zone 'Asia/Bangkok')::int + 543)::text, to_char(c.at at time zone 'Asia/Bangkok', 'YYYY-MM'),
      to_char(c.at at time zone 'Asia/Bangkok', 'YYYY-MM-DD') || '_' || substr(p_path, 1, 8) || '_' || regexp_replace(coalesce(c.fname, split_part(p_path, '/', 2)), '[\\/:*?"<>|]', '_', 'g'), false;
  $b$ || substr(v_src, i);
  execute v_new;
  -- an executive who is ticked as ผู้ลงข่าว may post (the RPCs check the right; the guard only stops other executive writes)
  v_src := pg_get_functiondef('private.readonly_guard'::regproc);
  v_new := replace(v_src, '''acad_profiles'')', '''acad_profiles'', ''acad_news'', ''acad_events'')');
  if v_new = v_src then raise exception 'readonly_guard patch did not apply'; end if;
  execute v_new;
  -- notifications with #/news or #/cal links belong to THK-Academic (its bell and devices)
  v_src := pg_get_functiondef('private.push_notify'::regproc);
  v_new := replace(v_src, '^#/(sv|tt|sub|lp|admins|academic)([/?]|$)', '^#/(sv|tt|sub|lp|admins|academic|news|cal)([/?]|$)');
  if v_new = v_src then raise exception 'push_notify patch did not apply'; end if;
  execute v_new;
end $$;
