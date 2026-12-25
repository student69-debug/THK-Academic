-- แบบฟอร์มสรุป มส. of one group: only the group's own วัดผลกลุ่มสาระ (fu_staff), not the head, the menu admins or the executives
create function public.fu_ms(p_round uuid, p_dept text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) or not exists (select 1 from public.fu_staff s where s.user_id = auth.uid() and s.dept = p_dept) then raise exception 'เฉพาะครูวัดผลของกลุ่มสาระนี้' using errcode = '42501'; end if;
  return jsonb_build_object('wait', (select count(*) from public.fu_reports r where r.round_id = p_round and r.dept = p_dept and r.kind = 'time' and r.status = 'sent'),
    'reports', (select coalesce(jsonb_agg(jsonb_build_object('kind', r.kind, 'name', r.name, 'code', r.code, 'course', r.course, 'total_periods', r.total_periods, 'done_periods', r.done_periods, 'rows',
        (select coalesce(jsonb_agg(jsonb_build_object('student_id', w.student_id, 'name', w.name, 'grade', w.grade, 'room', w.room, 'no', w.no, 'absent', w.absent, 'cause', w.cause) order by w.grade, w.room, w.no nulls last, w.student_id), '[]') from public.fu_rows w where w.report_id = r.id)) order by r.name, r.code), '[]')
      from public.fu_reports r where r.round_id = p_round and r.dept = p_dept and r.kind = 'time' and r.status = 'passed'));
end $$;
revoke all on function public.fu_ms(uuid, text) from public, anon;
grant execute on function public.fu_ms(uuid, text) to authenticated;
insert into public.help_faq (question, answer, keywords)
select 'แบบฟอร์มสรุป มส. เวลาเรียนไม่ครบ 80% กลุ่มสาระ ดาวน์โหลดตรงไหน', 'เฉพาะครูวัดผลกลุ่มสาระ: TK Follow Up to Success → แท็บ สรุปกลุ่มสาระ → "สรุป มส." · ระบบดึงรายชื่อจากรายงานเวลาเรียนที่ตรวจผ่านแล้วของกลุ่มให้เอง กด "ดาวน์โหลดแบบฟอร์มสรุป มส. (Excel)" ได้ไฟล์ตามแบบของโรงเรียน · บันทึกข้อความ (Word) กดลิงก์ในหน้าเดียวกัน แล้วเติมชื่อกลุ่มและจำนวนคนที่หน้านั้นบอกไว้ · ไม่เห็นแท็บนี้ = ยังไม่ได้ตั้งเป็นครูวัดผลกลุ่มสาระ หัวหน้ากลุ่มสาระหรืองานวัดผลเพิ่มให้ที่แท็บ ตั้งค่า', array['สรุป มส','แบบฟอร์ม มส','เวลาเรียนไม่ครบ 80','บันทึกข้อความ มส','ติด มส','รายชื่อ มส','วัดผลกลุ่มสาระ']
where not exists (select 1 from public.help_faq where question = 'แบบฟอร์มสรุป มส. เวลาเรียนไม่ครบ 80% กลุ่มสาระ ดาวน์โหลดตรงไหน');
