-- owner, 24 Dec 2026: tell a teacher when an admin makes them a research judge, with how many works already wait. Only when really added (not a repeat), nothing on removal
do $do$
declare d text := replace(pg_get_functiondef('public.rs_judge_set(text,uuid,boolean)'::regprocedure), chr(13), ''); n text;
begin
  n := replace(d, 'declare v_name text;', 'declare v_wait int; v_name text;');
  if n = d then raise exception 'patch 1'; end if; d := n;
  n := replace(d, 'values (v_dept, p_user, v_me) on conflict do nothing;', 'values (v_dept, p_user, v_me) on conflict do nothing;
    if found then
      select count(*) into v_wait from public.rs_works w join public.rs_terms t on t.term = w.term
       where w.dept = v_dept and w.status = ''sent'' and w.user_id <> p_user and t.published_at is null and not exists (select 1 from public.rs_scores s where s.work_id = w.id);
      perform private.push_notify(array[p_user], ''วิจัยในชั้นเรียน: คุณได้รับตั้งเป็นกรรมการตรวจ'',
        ''กลุ่มสาระ'' || v_dept || case when v_wait > 0 then '' · มีงานรอตรวจ '' || v_wait || '' เรื่อง'' else '' · ยังไม่มีงานรอตรวจ'' end, ''#/rs?tab=check'', ''rs-judge'');
    end if;');
  if n = d then raise exception 'patch 2'; end if;
  execute n;
end $do$;
insert into public.help_faq (question, answer, keywords) values
('ถูกตั้งเป็นกรรมการตรวจงานวิจัย มีแจ้งเตือนไหม', 'มี: เมื่อผู้ดูแลเพิ่มชื่อเป็นกรรมการของกลุ่มสาระ ครูคนนั้นได้แจ้งเตือน "วิจัยในชั้นเรียน: คุณได้รับตั้งเป็นกรรมการตรวจ" ที่กระดิ่งของ TK-Academic (และเด้งบนมือถือ ถ้าเปิดการแจ้งเตือนไว้) บอกกลุ่มสาระและจำนวนงานที่รอตรวจ แตะแล้วไปที่แท็บ ตรวจให้คะแนน · ถูกเอาชื่อออกไม่มีแจ้งเตือน · กรรมการที่ตั้งไว้ก่อน 24 ธ.ค. 2569 ไม่มีแจ้งย้อนหลัง', array['ตั้งเป็นกรรมการ','เป็นกรรมการวิจัย','แจ้งเตือนกรรมการ','ตั้งเป็นผู้ตรวจ','เป็นผู้ตรวจวิจัย']);
