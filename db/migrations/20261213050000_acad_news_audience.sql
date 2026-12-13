-- THK-Academic ข่าวสารและประกาศ: who sees each news (owner, 13 Dec 2026: "จะให้ใครเห็นประกาศนี้บ้าง เช่น แค่ครูหรือบุคลากร
-- หรือนักเรียนทั้ง หรือ แค่ ม.ต้น หรือม.ปลาย หรือเลือกระดับได้").
--   aud_staff  = ครูและบุคลากร see it (editors / THK-Academic admins always see every news, to manage it)
--   aud_grades = students (parent-role accounts) whose linked studying child is in one of these grades see it
-- Students read through the same RLS (their sign-in = role parent); files open through the same storage / acad-drive checks.
alter table public.acad_news add column aud_staff boolean not null default true,
  add column aud_grades int[] not null default '{}';
alter table public.acad_news add constraint acad_news_aud_check
  check ((aud_staff or cardinality(aud_grades) > 0) and aud_grades <@ array[1,2,3,4,5,6]);

-- grades of the caller's linked studying children (students / parents); empty for staff
create or replace function private.acad_my_grades() returns int[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct s.grade), '{}') from public.parent_links l join public.students s on s.id = l.student_id
   where l.user_id = auth.uid() and s.status = 'studying' and private.my_role() = 'parent'
$$;
revoke all on function private.acad_my_grades() from public, anon;
grant execute on function private.acad_my_grades() to authenticated;

drop policy if exists "staff read acad_news" on public.acad_news;
drop policy if exists "staff only" on public.acad_news;
create policy "staff read acad_news" on public.acad_news for select to authenticated
  using ((select private.is_staff()) and (aud_staff or (select private.acad_editor())));
create policy "students read acad_news" on public.acad_news for select to authenticated
  using (aud_grades && (select private.acad_my_grades()));
create policy "staff or own grade" on public.acad_news as restrictive for select to authenticated
  using ((select private.is_staff()) or aud_grades && (select private.acad_my_grades()));

-- save: audience from p.aud_staff / p.aud_grades; the notice goes to staff only (students have no THK-Academic push)
do $$
declare v_src text;
  v_new text;
begin
  v_src := replace(pg_get_functiondef('public.acad_news_save(jsonb)'::regprocedure), chr(13), '');
  v_new := replace(v_src, 'insert into public.acad_news (id, title, body, pinned, files, by_user, by_name)',
    'if not (coalesce((p->>''aud_staff'')::boolean, true) or jsonb_array_length(coalesce(p->''aud_grades'', ''[]'')) > 0) then raise exception ''เลือกผู้เห็นประกาศอย่างน้อย 1 กลุ่ม'' using errcode = ''22023''; end if;
  if exists (select 1 from jsonb_array_elements_text(coalesce(p->''aud_grades'', ''[]'')) g where g !~ ''^[1-6]$'') then raise exception ''ระดับชั้นไม่ถูกต้อง'' using errcode = ''22023''; end if;
  insert into public.acad_news (id, title, body, pinned, files, by_user, by_name, aud_staff, aud_grades)');
  if v_new = v_src then raise exception 'acad_news_save patch 1 did not apply'; end if;
  v_src := v_new;
  -- chr(13) stripped from both sides: the SQL Editor may keep the file's CRLF inside these multi-line literals
  v_new := replace(v_src, replace('auth.uid(), private.acad_name(auth.uid()))
  on conflict (id) do update set title = excluded.title, body = excluded.body, pinned = excluded.pinned, files = excluded.files, updated_at = now();', chr(13), ''),
    replace('auth.uid(), private.acad_name(auth.uid()), coalesce((p->>''aud_staff'')::boolean, true),
          array(select distinct g::int from jsonb_array_elements_text(coalesce(p->''aud_grades'', ''[]'')) g order by 1))
  on conflict (id) do update set title = excluded.title, body = excluded.body, pinned = excluded.pinned, files = excluded.files,
    aud_staff = excluded.aud_staff, aud_grades = excluded.aud_grades, updated_at = now();', chr(13), ''));
  if v_new = v_src then raise exception 'acad_news_save patch 2 did not apply'; end if;
  v_src := v_new;
  v_new := replace(v_src, 'if v_new and coalesce((p->>''notify'')::boolean, false) then',
    'if v_new and coalesce((p->>''notify'')::boolean, false) and coalesce((p->>''aud_staff'')::boolean, true) then');
  if v_new = v_src then raise exception 'acad_news_save patch 3 did not apply'; end if;
  execute v_new;
end $$;
