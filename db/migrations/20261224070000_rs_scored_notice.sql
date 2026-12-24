-- owner, 24 Dec 2026: tell the teacher when the research work has been scored. Once (the first save), never on a later change; no score / judge name in the text
do $do$
declare d text := replace(pg_get_functiondef('public.rs_score_save(uuid,jsonb,text)'::regprocedure), chr(13), ''); n text;
begin
  n := replace(d, 'v_me text;', 'v_me text; v_first boolean;');
  if n = d then raise exception 'patch 1'; end if; d := n;
  n := replace(d, '  insert into public.rs_scores (', '  v_first := not exists (select 1 from public.rs_scores s where s.work_id = p_work);   -- the work row is locked above
  insert into public.rs_scores (');
  if n = d then raise exception 'patch 2'; end if; d := n;
  n := replace(d, '  return jsonb_build_object(''ok'', true, ''total'', v_total);', '  if v_first then
    perform private.push_notify(array[w.user_id], ''วิจัยในชั้นเรียน: งานของคุณตรวจเสร็จแล้ว'', ''ภาคเรียน '' || w.term || '' · แตะเพื่อดูคะแนนรวม'', ''#/rs?tab=mine&term='' || w.term, ''rs-scored'');
  end if;
  return jsonb_build_object(''ok'', true, ''total'', v_total);');
  if n = d then raise exception 'patch 3'; end if;
  execute n;
end $do$;
insert into public.help_faq (question, answer, keywords) values
('งานวิจัยตรวจเสร็จแล้ว มีแจ้งเตือนไหม', 'มี: เมื่อผู้ตรวจบันทึกคะแนนครั้งแรก ครูเจ้าของงานได้แจ้งเตือน "วิจัยในชั้นเรียน: งานของคุณตรวจเสร็จแล้ว" ที่กระดิ่งของ TK-Academic (และเด้งบนมือถือ ถ้าเปิดการแจ้งเตือนไว้) แตะแล้วเห็นคะแนนรวม · ผู้ตรวจแก้คะแนนทีหลังไม่แจ้งซ้ำ · งานที่ตรวจไปก่อน 24 ธ.ค. 2569 ไม่มีแจ้งย้อนหลัง ดูได้ที่แท็บ ส่งงานวิจัย', array['แจ้งเตือนวิจัย','วิจัยตรวจเสร็จ','งานวิจัยตรวจแล้ว','วิจัยตรวจหรือยัง','รู้ว่าวิจัยตรวจแล้ว']);
