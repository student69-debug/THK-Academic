-- Lesson-plan files: add / remove one change at a time on the LOCKED current row
-- (the page used to send the whole list it loaded earlier, so two tabs or two quick picks dropped files).
-- lp_save keeps 'files' (whole list) for older pages; new keys:
--   add    = [{path, name, size}]  appended to the current list (a path already there is skipped)
--   remove = [path]                taken off the current list
create or replace function public.lp_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $function$
declare v_me uuid := auth.uid(); v_term text; v_kind text := coalesce(p->>'kind', 'plan'); r public.lp_plans; f jsonb; v_note text; v_list jsonb;
begin
  if v_me is null or not coalesce(private.is_staff(), false) or private.my_role() = 'executive' then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  if v_kind not in ('plan', 'post') then raise exception 'ชนิดเอกสารไม่ถูกต้อง' using errcode = '22023'; end if;
  select s.term into v_term from public.lp_settings s where s.id = 1;
  if v_kind = 'post' and not exists (select 1 from public.lp_plans x where x.user_id = v_me and x.term = v_term and x.kind = 'plan' and x.status = 'passed') then
    raise exception 'ส่งบันทึกหลังแผนได้เมื่อแผนการสอนของภาคเรียนนี้ผ่านแล้ว' using errcode = '22023';
  end if;
  insert into public.lp_plans (user_id, name, dept, term, kind)
  values (v_me, (select coalesce(pr.name, pr.email) from public.profiles pr where pr.id = v_me), (select sp.dept from public.ss_people sp where sp.user_id = v_me), v_term, v_kind)
  on conflict (user_id, term, kind) do nothing;
  select * into r from public.lp_plans where user_id = v_me and term = v_term and kind = v_kind for update;
  if p ? 'files' or p ? 'note' or p ? 'add' or p ? 'remove' then
    if r.status not in ('draft', 'returned') then raise exception 'ส่งแล้ว แก้ไม่ได้ระหว่างรอตรวจ / หลังผ่าน' using errcode = '42501'; end if;
    if p ? 'files' or p ? 'add' then
      if p ? 'files' then v_list := p->'files'; else v_list := coalesce(r.files, '[]'::jsonb); end if;
      if jsonb_typeof(v_list) <> 'array' then raise exception 'ไฟล์แนบไม่ถูกต้อง' using errcode = '22023'; end if;
      if p ? 'add' then
        if jsonb_typeof(p->'add') <> 'array' then raise exception 'ไฟล์แนบไม่ถูกต้อง' using errcode = '22023'; end if;
        for f in select * from jsonb_array_elements(p->'add') loop
          if not exists (select 1 from jsonb_array_elements(v_list) e where e->>'path' = f->>'path') then v_list := v_list || jsonb_build_array(f); end if;
        end loop;
      end if;
      if jsonb_array_length(v_list) > 10 then raise exception 'แนบได้ไม่เกิน 10 ไฟล์' using errcode = '22023'; end if;
      for f in select * from jsonb_array_elements(v_list) loop
        if coalesce(f->>'path', '') !~ ('^' || r.id || '/[a-z0-9-]{1,40}\.pdf$') or length(coalesce(f->>'name', '')) not between 1 and 200
           or not private.acad_file_owned('lesson-plans', f->>'path', v_me) then
          raise exception 'ไฟล์แนบไม่ถูกต้อง' using errcode = '22023';
        end if;
      end loop;
      update public.lp_plans set files = (select coalesce(jsonb_agg(jsonb_build_object('path', e->>'path', 'name', e->>'name', 'size', (e->>'size')::bigint)), '[]'::jsonb) from jsonb_array_elements(v_list) e),
        updated_at = now() where id = r.id;
      select * into r from public.lp_plans where id = r.id;
    end if;
    if p ? 'remove' then
      if jsonb_typeof(p->'remove') <> 'array' then raise exception 'ไฟล์แนบไม่ถูกต้อง' using errcode = '22023'; end if;
      update public.lp_plans set files = (select coalesce(jsonb_agg(e), '[]'::jsonb) from jsonb_array_elements(coalesce(r.files, '[]'::jsonb)) e
          where not exists (select 1 from jsonb_array_elements_text(p->'remove') x where x = e->>'path')),
        updated_at = now() where id = r.id;
    end if;
    if p ? 'note' then
      v_note := nullif(btrim(coalesce(p->>'note', '')), '');
      if length(v_note) > 500 then raise exception 'หมายเหตุยาวเกิน 500 ตัวอักษร' using errcode = '22023'; end if;
      update public.lp_plans set note = v_note, updated_at = now() where id = r.id;
    end if;
    select * into r from public.lp_plans where id = r.id;
  end if;
  return to_jsonb(r);
end $function$;

revoke all on function public.lp_save(jsonb) from public, anon;
grant execute on function public.lp_save(jsonb) to authenticated;
