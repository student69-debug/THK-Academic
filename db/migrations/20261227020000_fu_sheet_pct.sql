-- class time typed as a percentage: the typed value stays beside absent in the teacher's own sheet
do $m$ declare s text := pg_get_functiondef('public.fu_report_save(jsonb)'::regprocedure); x text[]; begin
  foreach x slice 1 in array array[
    ['private.fu_n(e.value, ''absent'', 400) absent', 'private.fu_n(e.value, ''absent'', 400) absent, private.fu_n(e.value, ''pct'', 100) pct'],
    ['''absent'', q.absent)', '''absent'', q.absent, ''pct'', q.pct)']
  ] loop
    if (length(s) - length(replace(s, x[1], ''))) / length(x[1]) <> 1 then raise exception 'save: %', x[1]; end if;
    s := replace(s, x[1], x[2]);
  end loop;
  execute s;
end $m$;

insert into public.help_faq (question, answer, keywords) values ('ติดตามเวลาเรียน กรอกเป็นร้อยละ เปอร์เซ็นต์ ได้ไหม', 'ได้ · TK Follow Up to Success → รายงานของฉัน → เวลาเรียน → ข้อ 2 เลือก "กรอกเป็นร้อยละเวลาเรียน (%)" แล้วใส่คาบที่สอนถึงวันติดตาม · ข้อ 3 พิมพ์ร้อยละของแต่ละคน เช่น 77 ระบบแปลงเป็นคาบที่ขาดให้ (ปัดเป็นคาบเต็ม แต่ไม่ปัดข้ามเกณฑ์ 80%) · ต่ำกว่า 80% ขึ้นช่องหมายเหตุ · ใช้กับใส่ทั้งห้อง วางจาก Excel และอัปโหลดไฟล์ได้ · สลับกลับเป็นจำนวนคาบได้ตลอด', array['ร้อยละ', 'เปอร์เซ็นต์', 'เวลาเรียนเป็น %', 'กรอกเป็นร้อยละ']);
