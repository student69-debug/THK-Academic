-- จัดสอนแทน + แลกคาบ, part 3 (16 Dec 2026): publish, on-screen signatures in each person's own account, edit after publish.
-- Spec: docs/superpowers/specs/2026-12-16-substitute-swap-design.md. Signature pictures: bucket ss-signs (JPEG), moved to Drive by acad-drive.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ss-signs', 'ss-signs', false, 307200, array['image/jpeg'])
on conflict (id) do nothing;

-- is it this person's turn to sign? role row (p_item) | requester | head | deputy
create or replace function private.ss_sign_turn(p_leave uuid, p_role text, p_item uuid, p_uid uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare l public.ss_leaves; v_dept text;
begin
  select * into l from public.ss_leaves where id = p_leave;
  if not found or l.status <> 'active' or l.flow <> 'published' or l.subject_kind is null or p_uid is null then return false; end if;
  if p_role = 'row' then
    return exists (select 1 from public.ss_subs x where x.id = p_item and x.leave_id = p_leave and x.status = 'assigned'
                   and x.kind in ('sub', 'swap') and x.sub_user = p_uid and x.signed_at is null);
  elsif p_role = 'requester' then
    return l.user_id = p_uid and not exists (select 1 from public.ss_signs s where s.leave_id = p_leave and s.role = 'requester');
  elsif p_role = 'head' then
    if not exists (select 1 from public.ss_signs s where s.leave_id = p_leave and s.role = 'requester')
       or exists (select 1 from public.ss_signs s where s.leave_id = p_leave and s.role = 'head') then return false; end if;
    select dept into v_dept from public.ss_people where user_id = l.user_id;
    if exists (select 1 from public.ss_heads h where h.dept = v_dept) then
      return exists (select 1 from public.ss_heads h where h.dept = v_dept and h.user_id = p_uid);
    end if;
    -- no head set for the กลุ่มสาระ: a TK-Academic admin signs as head
    return exists (select 1 from public.profiles pr where pr.id = p_uid and coalesce((pr.app_access ->> 'acad_admin')::boolean, false)
                   and pr.role not in ('pending', 'parent', 'security'));
  elsif p_role = 'deputy' then
    return exists (select 1 from public.ss_signs s where s.leave_id = p_leave and s.role = 'head')
       and not exists (select 1 from public.ss_signs s where s.leave_id = p_leave and s.role = 'deputy')
       and exists (select 1 from public.ss_settings st where st.id = 1 and st.deputy_user = p_uid);
  end if;
  return false;
end $$;
revoke all on function private.ss_sign_turn(uuid, text, uuid, uuid) from public, anon, authenticated;

-- upload: <leave id>/<requester|head|deputy|item id>-<6..20 a-z0-9>.jpg, only while that signature is the caller's turn, < 50 a day
create or replace function private.ss_sign_upload_ok(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare m text[]; v_leave uuid; v_part text;
begin
  m := regexp_match(p_name, '^([0-9a-f-]{36})/([a-z]+|[0-9a-f-]{36})-[a-z0-9]{6,20}\.jpg$');
  if m is null or not coalesce(private.is_staff(), false) then return false; end if;
  v_leave := private.as_uuid(m[1]); v_part := m[2];
  if (select count(*) from storage.objects o where o.bucket_id = 'ss-signs' and o.owner = auth.uid() and o.created_at > now() - interval '1 day')
     + (select count(*) from private.acad_drive_files d where d.bucket = 'ss-signs' and d.owner = auth.uid() and d.created_at > now() - interval '1 day') >= 50 then
    return false; end if;
  if v_part in ('requester', 'head', 'deputy') then return private.ss_sign_turn(v_leave, v_part, null, auth.uid()); end if;
  return private.ss_sign_turn(v_leave, 'row', private.as_uuid(v_part), auth.uid());
end $$;
revoke all on function private.ss_sign_upload_ok(text) from public, anon;
grant execute on function private.ss_sign_upload_ok(text) to authenticated;

create policy "ss signs upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'ss-signs' and private.ss_sign_upload_ok(name));
create policy "ss signs read" on storage.objects for select to authenticated
  using (bucket_id = 'ss-signs' and (owner = auth.uid() or private.ss_form_read(private.as_uuid(split_part(name, '/', 1)))));
create policy "ss signs delete" on storage.objects for delete to authenticated
  using (bucket_id = 'ss-signs' and owner = auth.uid());

create or replace function private.ss_heads_of(p_leave uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select array_agg(h.user_id) from public.ss_leaves l join public.ss_people pp on pp.user_id = l.user_id join public.ss_heads h on h.dept = pp.dept where l.id = p_leave),
    (select array_agg(pr.id) from public.profiles pr where coalesce((pr.app_access ->> 'acad_admin')::boolean, false) and pr.role not in ('pending', 'parent', 'security'))) $$;
revoke all on function private.ss_heads_of(uuid) from public, anon, authenticated;

-- a published form changed: the row's signature, head and deputy go; old teacher told; new teacher asked to sign
create or replace function private.ss_after_edit(p_item uuid, p_old_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare x public.ss_subs; l public.ss_leaves; v_had_head boolean;
begin
  select * into x from public.ss_subs where id = p_item;
  select * into l from public.ss_leaves where id = x.leave_id;
  if l.flow = 'draft' then return; end if;
  update public.ss_subs set sign_path = null, signed_at = null where id = p_item;
  v_had_head := exists (select 1 from public.ss_signs where leave_id = l.id and role = 'head');
  delete from public.ss_signs where leave_id = l.id and role in ('head', 'deputy');
  update public.ss_leaves set flow = 'published', rev = rev + 1 where id = l.id;
  if p_old_user is not null and p_old_user is distinct from x.sub_user then
    perform private.push_notify(array[p_old_user], 'จัดสอนแทน: ยกเลิกคาบของคุณ',
      to_char(x.day, 'DD/MM') || ' คาบ ' || x.period || ' ม.' || x.grade || '/' || x.room || ' · แตะเพื่อดู', '#/sub/mine', 'sub-removed');
  end if;
  if x.status = 'assigned' and x.sub_user is not null then
    perform private.push_notify(array[x.sub_user], case when l.subject_kind is null then 'จัดสอนแทน: คุณมีคาบสอนแทน' else 'จัดสอนแทน: มีคาบให้ลงชื่อรับทราบ' end,
      to_char(x.day, 'DD/MM') || ' คาบ ' || x.period || ' ม.' || x.grade || '/' || x.room || ' · แตะเพื่อดู',
      case when l.subject_kind is null then '#/sub/mine' else '#/sub/form/' || l.id end, case when l.subject_kind is null then 'sub-assigned' else 'sub-sign' end);
  end if;
  if v_had_head then
    perform private.push_notify(private.ss_heads_of(l.id), 'จัดสอนแทน: แบบฟอร์มมีการแก้ ขอลงนามใหม่', 'แตะเพื่อดูแบบจัดสอนแทน', '#/sub/form/' || l.id, 'sub-sign');
  end if;
end $$;
revoke all on function private.ss_after_edit(uuid, uuid) from public, anon, authenticated;

create or replace function public.ss_publish(p_leave uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.ss_leaves; n int; x record; v text; v_me text := private.ss_me(); u uuid; k int;
begin
  perform private.ss_need_arranger();
  select * into l from public.ss_leaves where id = p_leave and status = 'active' for update;
  if not found then raise exception 'ไม่พบการลานี้ หรือถูกยกเลิกแล้ว' using errcode = 'P0002'; end if;
  if not l.form then raise exception 'การลานี้บันทึกแบบเดิม ใช้ตารางรายวันจัดครูแทน' using errcode = '22023'; end if;
  if l.flow <> 'draft' then raise exception 'ประกาศไปแล้ว' using errcode = '22023'; end if;
  select count(*) into n from public.ss_subs where leave_id = p_leave and status = 'waiting';
  if n > 0 then raise exception 'ยังมีคาบรอจัด % คาบ จัดให้ครบหรือเลือกไม่จัดก่อนประกาศ', n using errcode = '22023'; end if;
  for x in select * from public.ss_subs where leave_id = p_leave and status = 'assigned' for update loop
    v := private.ss_busy(x.sub_user, x.day, x.period, array[x.id]);
    if v = '' and x.kind = 'swap' then v := private.ss_busy(x.orig_user, x.swap_day, x.swap_period, array[x.id]); end if;
    if v <> '' then raise exception 'ประกาศไม่ได้: % คาบ % ม.%/% มีครูไม่ว่างแล้ว จัดคาบนี้ใหม่', to_char(x.day, 'DD/MM'), x.period, x.grade, x.room using errcode = '23P01'; end if;
  end loop;
  update public.ss_leaves set flow = 'published', published_at = now(), published_by = auth.uid(), rev = rev + 1 where id = p_leave;
  for u, k in select s.sub_user, count(*) from public.ss_subs s where s.leave_id = p_leave and s.status = 'assigned' group by s.sub_user loop
    perform private.push_notify(array[u], case when l.subject_kind is null then 'จัดสอนแทน: คุณมีคาบสอนแทน' else 'จัดสอนแทน: มีคาบให้ลงชื่อรับทราบ' end,
      'แทน / แลกคาบ ' || k || ' คาบ · แตะเพื่อดู', case when l.subject_kind is null then '#/sub/mine' else '#/sub/form/' || p_leave end,
      case when l.subject_kind is null then 'sub-assigned' else 'sub-sign' end);
  end loop;
  update public.ss_subs set notified_rev = l.rev + 1 where leave_id = p_leave and status = 'assigned';
  if l.subject_kind is not null then
    perform private.push_notify(array[l.user_id], 'จัดสอนแทน: ลงชื่อผู้ขออนุญาต', 'แบบจัดสอนแทน / แลกคาบ · แตะเพื่อลงชื่อ', '#/sub/form/' || p_leave, 'sub-sign');
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.ss_sign(p_leave uuid, p_role text, p_item uuid, p_decision text, p_note text, p_path text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.ss_leaves; v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_done boolean; v_me uuid := auth.uid();
begin
  if v_me is null or not coalesce(private.is_staff(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into l from public.ss_leaves where id = p_leave for update;
  if not found then raise exception 'ไม่พบแบบฟอร์มนี้' using errcode = 'P0002'; end if;
  if p_role not in ('row', 'requester', 'head', 'deputy') or not private.ss_sign_turn(p_leave, p_role, p_item, v_me) then
    raise exception 'ยังไม่ถึงลำดับลงชื่อของคุณ หรือคุณไม่ใช่ผู้ลงชื่อช่องนี้' using errcode = '42501'; end if;
  if p_path is null or p_path !~ ('^' || p_leave || '/' || case when p_role = 'row' then p_item::text else p_role end || '-[a-z0-9]{6,20}\.jpg$')
     or not private.acad_file_owned('ss-signs', p_path, v_me) then
    raise exception 'ไฟล์ลายมือชื่อไม่ถูกต้อง วาดลายมือชื่อแล้วกดบันทึกใหม่' using errcode = '22023'; end if;
  if p_role in ('head', 'deputy') then
    if p_decision is null or p_decision not in ('allow', 'other') then raise exception 'เลือกความเห็น' using errcode = '22023'; end if;
    if p_decision = 'other' and (v_note is null or length(v_note) < 3) then raise exception 'ระบุความเห็นอื่น 3–200 ตัวอักษร' using errcode = '22023'; end if;
    if length(coalesce(v_note, '')) > 200 then raise exception 'ระบุความเห็นอื่น 3–200 ตัวอักษร' using errcode = '22023'; end if;
  end if;
  if p_role = 'row' then
    update public.ss_subs set sign_path = p_path, signed_at = now() where id = p_item;
  else
    insert into public.ss_signs (leave_id, role, user_id, decision, note, sign_path)
    values (p_leave, p_role, v_me, case when p_role in ('head', 'deputy') then p_decision end, case when p_decision = 'other' then v_note end, p_path);
  end if;
  if p_role = 'requester' then
    perform private.push_notify(private.ss_heads_of(p_leave), 'จัดสอนแทน: แบบฟอร์มรอหัวหน้ากลุ่มสาระลงนาม', 'แตะเพื่อดูแบบจัดสอนแทน', '#/sub/form/' || p_leave, 'sub-sign');
  elsif p_role = 'head' then
    perform private.push_notify(array(select deputy_user from public.ss_settings where id = 1 and deputy_user is not null),
      'จัดสอนแทน: แบบฟอร์มรอรองผู้อำนวยการอนุญาต', 'แตะเพื่อดูแบบจัดสอนแทน', '#/sub/form/' || p_leave, 'sub-sign');
  end if;
  v_done := exists (select 1 from public.ss_signs where leave_id = p_leave and role = 'requester')
    and exists (select 1 from public.ss_signs where leave_id = p_leave and role = 'head')
    and exists (select 1 from public.ss_signs where leave_id = p_leave and role = 'deputy')
    and not exists (select 1 from public.ss_subs where leave_id = p_leave and status = 'assigned' and signed_at is null);
  if v_done then
    update public.ss_leaves set flow = 'signed' where id = p_leave;
    if l.by_user is not null then
      perform private.push_notify(array[l.by_user], 'จัดสอนแทน: แบบฟอร์มลงนามครบแล้ว', 'พิมพ์ได้ · แตะเพื่อดู', '#/sub/form/' || p_leave, 'sub-signed');
    end if;
  end if;
  return jsonb_build_object('ok', true, 'flow', case when v_done then 'signed' else l.flow end);
end $$;

create or replace function public.ss_form(p_leave uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.ss_leaves; c record; v_me uuid := auth.uid(); v_dept text;
begin
  if v_me is null or not private.ss_form_read(p_leave) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into l from public.ss_leaves where id = p_leave;
  select * into c from private.ss_term();
  select dept into v_dept from public.ss_people where user_id = l.user_id;
  return jsonb_build_object(
    'leave', to_jsonb(l) || jsonb_build_object('name', (select coalesce(name, email) from public.profiles where id = l.user_id), 'dept', v_dept,
      'days', (select count(*) from generate_series(l.from_date, l.to_date, interval '1 day') g where extract(isodow from g) between 1 and 5)),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'day', x.day, 'period', x.period, 'grade', x.grade, 'room', x.room,
        'subject', x.subject, 'place', x.place, 'kind', x.kind, 'status', x.status, 'note', x.note, 'locked', x.locked,
        'sub_user', x.sub_user, 'sub_name', (select coalesce(name, email) from public.profiles where id = x.sub_user),
        'swap_day', x.swap_day, 'swap_period', x.swap_period, 'swap_grade', x.swap_grade, 'swap_room', x.swap_room, 'swap_subject', x.swap_subject,
        'starts', to_char(tp.starts, 'HH24:MI'), 'ends', to_char(tp.ends, 'HH24:MI'), 'sign_path', x.sign_path, 'signed_at', x.signed_at,
        'run', case when x.status = 'assigned' then private.ss_run(private.ss_day_periods(x.sub_user, x.day)) end)
        order by x.day, x.period, x.grade, x.room)
      from public.ss_subs x left join public.tt_periods tp on tp.year = c.y and tp.term = c.t and tp.period = x.period
      where x.leave_id = p_leave and x.status <> 'cancelled'), '[]'),
    'signs', coalesce((select jsonb_agg(jsonb_build_object('role', s.role, 'user_id', s.user_id, 'name', (select coalesce(name, email) from public.profiles where id = s.user_id),
        'decision', s.decision, 'note', s.note, 'sign_path', s.sign_path, 'at', s.at)) from public.ss_signs s where s.leave_id = p_leave), '[]'),
    'heads', coalesce((select jsonb_agg(coalesce(pr.name, pr.email)) from public.ss_heads h join public.profiles pr on pr.id = h.user_id where h.dept = v_dept), '[]'),
    'deputy', (select jsonb_build_object('name', st.deputy_name, 'set', st.deputy_user is not null) from public.ss_settings st where st.id = 1),
    'max_run', (select max_run from public.ss_settings where id = 1),
    'can', jsonb_build_object('arrange', private.ss_arranger(),
      'rows', coalesce((select jsonb_agg(x.id) from public.ss_subs x where x.leave_id = p_leave and private.ss_sign_turn(p_leave, 'row', x.id, v_me)), '[]'),
      'requester', private.ss_sign_turn(p_leave, 'requester', null, v_me),
      'head', private.ss_sign_turn(p_leave, 'head', null, v_me),
      'deputy', private.ss_sign_turn(p_leave, 'deputy', null, v_me)));
end $$;

create or replace function public.ss_sign_todo() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(t), '[]') from (
    select jsonb_build_object('leave_id', x.leave_id, 'role', 'row', 'item_id', x.id) t
      from public.ss_subs x join public.ss_leaves l on l.id = x.leave_id
      where x.sub_user = auth.uid() and l.flow = 'published' and private.ss_sign_turn(l.id, 'row', x.id, auth.uid())
    union all
    select jsonb_build_object('leave_id', l.id, 'role', r.role, 'item_id', null)
      from public.ss_leaves l cross join (values ('requester'), ('head'), ('deputy')) r(role)
      where l.flow = 'published' and l.status = 'active' and private.ss_sign_turn(l.id, r.role, null, auth.uid())) z
  where coalesce(private.is_staff(), false) $$;

create or replace function public.ss_heads_set(p_dept text, p_user uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_dept text := nullif(btrim(coalesce(p_dept, '')), '');
begin
  if auth.uid() is null or not private.acad_admin() then raise exception 'เฉพาะผู้ดูแล TK-Academic' using errcode = '42501'; end if;
  if v_dept is null or length(v_dept) > 40 then raise exception 'เลือกกลุ่มสาระ' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = p_user and role not in ('pending', 'parent', 'security')) then
    raise exception 'ไม่พบบัญชีครูนี้' using errcode = '22023'; end if;
  if p_on then insert into public.ss_heads (dept, user_id, by_name) values (v_dept, p_user, private.ss_me()) on conflict do nothing;
  else delete from public.ss_heads where dept = v_dept and user_id = p_user; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.ss_settings_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_run int := (p ->> 'max_run')::int; v_dep uuid := nullif(p ->> 'deputy_user', '')::uuid; v_name text := nullif(btrim(coalesce(p ->> 'deputy_name', '')), '');
begin
  if auth.uid() is null or not private.acad_admin() then raise exception 'เฉพาะผู้ดูแล TK-Academic' using errcode = '42501'; end if;
  if v_run is null or v_run not between 1 and 8 then raise exception 'คาบติดกันสูงสุด 1–8' using errcode = '22023'; end if;
  if v_name is null or length(v_name) > 100 then raise exception 'ระบุชื่อรองผู้อำนวยการ (ไม่เกิน 100 ตัวอักษร)' using errcode = '22023'; end if;
  if v_dep is not null and not exists (select 1 from public.profiles where id = v_dep and role not in ('pending', 'parent', 'security')) then
    raise exception 'ไม่พบบัญชีนี้' using errcode = '22023'; end if;
  update public.ss_settings set max_run = v_run, deputy_user = v_dep, deputy_name = v_name, by_name = private.ss_me(), at = now() where id = 1;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.ss_publish(uuid), public.ss_sign(uuid, text, uuid, text, text, text), public.ss_form(uuid), public.ss_sign_todo(),
  public.ss_heads_set(text, uuid, boolean), public.ss_settings_save(jsonb) from public, anon;
grant execute on function public.ss_publish(uuid), public.ss_sign(uuid, text, uuid, text, text, text), public.ss_form(uuid), public.ss_sign_todo(),
  public.ss_heads_set(text, uuid, boolean), public.ss_settings_save(jsonb) to authenticated;

-- Drive: acad-drive moves ss-signs; read right = the file is a signature of a form the caller may read
alter table private.acad_drive_files drop constraint acad_drive_files_bucket_check;
alter table private.acad_drive_files add constraint acad_drive_files_bucket_check check (bucket in ('sv-photos', 'lesson-plans', 'acad-news', 'ss-signs'));
do $$
declare v_src text; v_new text; i int;
begin
  v_src := pg_get_functiondef('public.acad_file_read'::regproc);
  v_new := replace(v_src, 'else false end', $b$when 'ss-signs' then private.ss_form_read(private.as_uuid(split_part(p_path, '/', 1)))
      and (exists (select 1 from public.ss_signs s where s.sign_path = p_path) or exists (select 1 from public.ss_subs x where x.sign_path = p_path))
    else false end$b$);
  if v_new = v_src then raise exception 'acad_file_read patch did not apply'; end if;
  execute v_new;
  v_src := pg_get_functiondef('public.acad_drive_take'::regproc);
  v_new := replace(v_src, '''lesson-plans'', ''acad-news'')', '''lesson-plans'', ''acad-news'', ''ss-signs'')');
  if v_new = v_src then raise exception 'acad_drive_take patch did not apply'; end if;
  execute v_new;
  v_src := pg_get_functiondef('private.acad_drive_kick'::regproc);
  v_new := replace(v_src, '''lesson-plans'', ''acad-news'')', '''lesson-plans'', ''acad-news'', ''ss-signs'')');
  if v_new = v_src then raise exception 'acad_drive_kick patch did not apply'; end if;
  execute v_new;
  v_src := pg_get_functiondef('public.drive_sync_target'::regproc);
  i := length(v_src) - strpos(reverse(v_src), reverse('end if;')) - length('end if;') + 2;
  if i < 2 or substr(v_src, i, 7) <> 'end if;' then raise exception 'drive_sync_target patch: end if not found'; end if;
  v_new := left(v_src, i - 1) || $b$elsif p_bucket = 'ss-signs' then
    select l.from_date into c from public.ss_leaves l where l.id::text = split_part(p_path, '/', 1);
    if not found then return; end if;
    return query select 'จัดสอนแทน', (extract(year from c.from_date)::int + 543)::text, to_char(c.from_date, 'YYYY-MM'),
      'ลายมือชื่อ_' || to_char(c.from_date, 'YYYY-MM-DD') || '_' || substr(p_path, 1, 8) || '_' || split_part(split_part(p_path, '/', 2), '-', 1) || '.jpg', false;
  $b$ || substr(v_src, i);
  execute v_new;
  -- the deputy director (often role executive) signs: only the signature row and the leave's flow
  v_src := pg_get_functiondef('private.readonly_guard'::regproc);
  v_new := replace(v_src, 'or (tg_table_name = ''mx_staff'' and private.acad_admin())',
    'or (tg_table_name = ''mx_staff'' and private.acad_admin())
              or (tg_table_name in (''ss_signs'', ''ss_leaves'') and exists (select 1 from public.ss_settings st where st.id = 1 and st.deputy_user = auth.uid()))');
  if v_new = v_src then raise exception 'readonly_guard patch did not apply'; end if;
  execute v_new;
  -- history: swaps, publish / signed, signatures, heads, settings
  v_src := pg_get_functiondef('private.acad_hist_trg'::regproc);
  v_new := replace(v_src, 'case new.status when ''assigned'' then ''จัดครูแทน'' when ''none'' then ''ไม่จัดครูแทน'' else ''กลับเป็นรอจัด'' end,',
    'case when new.status = ''assigned'' and new.kind = ''swap'' then ''แลกคาบ'' when new.status = ''assigned'' then ''จัดครูแทน'' when new.status = ''none'' then ''ไม่จัดครูแทน'' else ''กลับเป็นรอจัด'' end,');
  if v_new = v_src then raise exception 'acad_hist_trg patch 1 did not apply'; end if;
  v_src := v_new;
  v_new := replace(v_src, '    elsif (new.from_date, new.to_date, new.kind) is distinct from (old.from_date, old.to_date, old.kind) then',
    $b$    elsif new.flow is distinct from old.flow and new.flow in ('published', 'signed') then
      perform private.acad_log('sub', case new.flow when 'published' then 'ประกาศแบบจัดสอนแทน' else 'ลงนามครบ' end,
        coalesce(private.acad_name(new.user_id), '-') || ' · ' || private.acad_d(new.from_date), new.id::text);
    elsif (new.from_date, new.to_date, new.kind) is distinct from (old.from_date, old.to_date, old.kind) then$b$);
  if v_new = v_src then raise exception 'acad_hist_trg patch 2 did not apply'; end if;
  v_src := v_new;
  v_new := replace(v_src, '  elsif t = ''ss_people'' then',
    $b$    if new.signed_at is not null and old.signed_at is null then
      perform private.acad_log('sub', 'ลงลายมือชื่อ', 'ครูผู้รับแลก / แทน · ' || coalesce(private.acad_name(new.sub_user), '-') || ' · ' || private.acad_d(new.day) || ' คาบ ' || new.period, new.leave_id::text);
    end if;
  elsif t = 'ss_signs' then
    perform private.acad_log('sub', 'ลงลายมือชื่อ', case new.role when 'requester' then 'ผู้ขออนุญาต' when 'head' then 'หัวหน้ากลุ่มสาระ' else 'รองผู้อำนวยการ' end
      || ' · ' || coalesce(private.acad_name(new.user_id), '-') || case when new.decision = 'other' then coalesce(' · ' || new.note, '') else '' end, new.leave_id::text);
  elsif t = 'ss_heads' then
    if tg_op = 'DELETE' then perform private.acad_log('sub', 'หัวหน้ากลุ่มสาระ (ลงนาม)', 'เอาออก ' || coalesce(private.acad_name(old.user_id), '-') || ' · ' || old.dept);
    else perform private.acad_log('sub', 'หัวหน้ากลุ่มสาระ (ลงนาม)', 'ให้ ' || coalesce(private.acad_name(new.user_id), '-') || ' · ' || new.dept); end if;
  elsif t = 'ss_settings' then
    perform private.acad_log('sub', 'ตั้งค่าจัดสอนแทน', 'คาบติดกันสูงสุด ' || new.max_run || ' · รองผู้อำนวยการ ' || coalesce(private.acad_name(new.deputy_user), 'ยังไม่ตั้ง'));
  elsif t = 'ss_people' then$b$);
  if v_new = v_src then raise exception 'acad_hist_trg patch 3 did not apply'; end if;
  execute v_new;
end $$;
create trigger acad_history after insert on public.ss_signs for each row execute function private.acad_hist_trg();
create trigger acad_history after insert or delete on public.ss_heads for each row execute function private.acad_hist_trg();
create trigger acad_history after update on public.ss_settings for each row execute function private.acad_hist_trg();
