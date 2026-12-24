-- menu admins delete an evaluation with all its answers (no bin: answers are anonymous). p_answers = the number of answers the page showed, so answers that came in meanwhile are never lost unseen
create function public.ev_form_delete(p_form uuid, p_answers int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare f public.ev_forms; n int;
begin
  if auth.uid() is null or not coalesce(private.acad_menu('ev'), false) then raise exception 'เฉพาะผู้ดูแลเมนูนี้' using errcode = '42501'; end if;
  select * into f from public.ev_forms where id = p_form for update;
  if not found then raise exception 'ไม่พบแบบประเมินนี้' using errcode = 'P0002'; end if;
  select count(*) into n from public.ev_answers where form_id = p_form;
  if p_answers is distinct from n then raise exception 'มีผู้ตอบเพิ่ม ตอนนี้ % คน โหลดหน้าใหม่แล้วตรวจอีกครั้ง', n using errcode = 'PT409'; end if;
  if not exists (select 1 from public.ev_forms where id <> p_form) then raise exception 'เหลือแบบประเมินชุดเดียว ลบไม่ได้ ให้ปิดรับหรือแก้ไขแทน' using errcode = '22023'; end if;
  delete from public.ev_forms where id = p_form;
  perform private.acad_log('ev', 'ลบแบบประเมิน', f.subtitle || ' · คำตอบ ' || n || ' คน', p_form::text);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.ev_form_delete(uuid, int) from public, anon;
grant execute on function public.ev_form_delete(uuid, int) to authenticated;
