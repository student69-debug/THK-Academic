-- สมาชิกวิชาการ (owner, 16 Dec 2026: list of the 80 people of กลุ่มบริหารวิชาการ, "อยู่ในเมนูลงข่าวสารและประกาศ", "ทำเลย"):
-- a ticked list of accounts; a news can be shown to (and notify) only these members.
create table if not exists public.acad_members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  by_user uuid, by_name text, at timestamptz not null default now());
alter table public.acad_members enable row level security;
revoke all on public.acad_members from anon, authenticated;
grant select on public.acad_members to authenticated;
drop policy if exists "staff read acad_members" on public.acad_members;
create policy "staff read acad_members" on public.acad_members for select to authenticated using ((select private.is_staff()));
drop policy if exists "staff only" on public.acad_members;
create policy "staff only" on public.acad_members as restrictive for select to authenticated using ((select private.is_staff()));
drop trigger if exists zz_readonly_guard on public.acad_members;
create trigger zz_readonly_guard before insert or update or delete on public.acad_members for each statement execute function private.readonly_guard();

-- is the caller a member (used by the acad_news read policy as the caller)
create or replace function private.acad_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.acad_members m where m.user_id = auth.uid()) $$;
revoke all on function private.acad_member() from public, anon;
grant execute on function private.acad_member() to authenticated;

-- tick / untick many at once (TK-Academic admins)
create or replace function public.acad_member_set(p_users uuid[], p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if auth.uid() is null or not coalesce(private.acad_admin(), false) then raise exception 'เฉพาะผู้ดูแล TK-Academic' using errcode = '42501'; end if;
  if p_users is null or cardinality(p_users) = 0 or cardinality(p_users) > 500 then raise exception 'เลือก 1–500 คน' using errcode = '22023'; end if;
  if p_on then
    insert into public.acad_members (user_id, by_user, by_name)
    select pr.id, auth.uid(), private.acad_name(auth.uid()) from public.profiles pr
     where pr.id = any (p_users) and pr.role not in ('pending', 'parent', 'security')
    on conflict (user_id) do nothing;
  else
    delete from public.acad_members where user_id = any (p_users);
  end if;
  get diagnostics n = row_count;
  if n > 0 then
    perform private.acad_log('news', case when p_on then 'เพิ่มสมาชิกวิชาการ' else 'เอาออกจากสมาชิกวิชาการ' end,
      n || ' คน: ' || (select string_agg(coalesce(pr.name, pr.email), ', ') from public.profiles pr where pr.id = any (p_users)));
  end if;
  return jsonb_build_object('ok', true, 'changed', n);
end $$;
revoke all on function public.acad_member_set(uuid[], boolean) from public, anon;
grant execute on function public.acad_member_set(uuid[], boolean) to authenticated;

-- news audience: members
alter table public.acad_news add column if not exists aud_members boolean not null default false;
alter table public.acad_news drop constraint if exists acad_news_aud_check;
alter table public.acad_news add constraint acad_news_aud_check
  check ((aud_staff or aud_members or cardinality(aud_grades) > 0) and aud_grades <@ array[1, 2, 3, 4, 5, 6]);
drop policy if exists "staff read acad_news" on public.acad_news;
create policy "staff read acad_news" on public.acad_news for select to authenticated
  using ((select private.is_staff()) and (aud_staff or (aud_members and (select private.acad_member())) or (select private.acad_editor())));

create or replace function public.acad_news_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := private.as_uuid(p->>'id');
  v_title text := btrim(coalesce(p->>'title', ''));
  v_files jsonb := coalesce(p->'files', '[]');
  v_staff boolean := coalesce((p->>'aud_staff')::boolean, true);
  v_members boolean := coalesce((p->>'aud_members')::boolean, false);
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
    if not exists (select 1 from public.acad_news n where n.id = v_id and n.files @> jsonb_build_array(jsonb_build_object('path', f->>'path')))
       and not private.acad_file_owned('acad-news', f->>'path', auth.uid()) then
      raise exception 'ไม่พบไฟล์แนบที่อัปโหลด' using errcode = '22023'; end if;
  end loop;
  v_new := not exists (select 1 from public.acad_news where id = v_id);
  if not (v_staff or v_members or jsonb_array_length(coalesce(p->'aud_grades', '[]')) > 0) then raise exception 'เลือกผู้เห็นประกาศอย่างน้อย 1 กลุ่ม' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements_text(coalesce(p->'aud_grades', '[]')) g where g !~ '^[1-6]$') then raise exception 'ระดับชั้นไม่ถูกต้อง' using errcode = '22023'; end if;
  insert into public.acad_news (id, title, body, pinned, files, by_user, by_name, aud_staff, aud_members, aud_grades)
  values (v_id, v_title, left(coalesce(p->>'body', ''), 5000), coalesce((p->>'pinned')::boolean, false),
          (select coalesce(jsonb_agg(jsonb_build_object('path', e->>'path', 'name', e->>'name', 'type', case when e->>'path' like '%.pdf' then 'pdf' else 'image' end)), '[]') from jsonb_array_elements(v_files) e),
          auth.uid(), private.acad_name(auth.uid()), v_staff, v_members,
          array(select distinct g::int from jsonb_array_elements_text(coalesce(p->'aud_grades', '[]')) g order by 1))
  on conflict (id) do update set title = excluded.title, body = excluded.body, pinned = excluded.pinned, files = excluded.files,
    aud_staff = excluded.aud_staff, aud_members = excluded.aud_members, aud_grades = excluded.aud_grades, updated_at = now();
  perform private.acad_log('news', case when v_new then 'ลงข่าว' else 'แก้ข่าว' end, v_title, v_id::text);
  if v_new and coalesce((p->>'notify')::boolean, false) and (v_staff or v_members) then
    perform private.push_notify(array(select pr.id from public.profiles pr where pr.role not in ('pending', 'parent', 'security')
        and (v_staff or exists (select 1 from public.acad_members m where m.user_id = pr.id))),
      'ข่าวสารและประกาศ: ' || left(v_title, 80), left(regexp_replace(coalesce(p->>'body', ''), '\s+', ' ', 'g'), 120),
      '#/news?id=' || v_id, 'news');
  end if;
  if v_new and coalesce((p->>'notify')::boolean, false) and jsonb_array_length(coalesce(p->'aud_grades', '[]')) > 0 then
    perform private.push_notify(array(select distinct l.user_id from public.parent_links l
        join public.students s on s.id = l.student_id join public.profiles pr on pr.id = l.user_id
       where pr.role = 'parent' and s.status = 'studying'
         and s.grade in (select g::int from jsonb_array_elements_text(p->'aud_grades') g)),
      'ข่าวสารและประกาศ: ' || left(v_title, 80), left(regexp_replace(coalesce(p->>'body', ''), '\s+', ' ', 'g'), 120),
      '#/news?id=' || v_id, 'news');
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
