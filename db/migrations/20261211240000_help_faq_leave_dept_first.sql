-- จัดสอนแทน: pick the กลุ่มสาระ first in the leave dialog (11 Dec 2026)
update public.help_faq
   set answer = replace(answer, 'เลือกครู ประเภท', 'เลือกกลุ่มสาระก่อน (รายชื่อครูจะเหลือเฉพาะกลุ่มนั้น หรือเลือก "ทุกกลุ่มสาระ") แล้วเลือกครู ประเภท'),
       keywords = keywords || array['เลือกกลุ่มสาระ','กลุ่มสาระครูลา']
 where id = 260 and answer like '%เลือกครู ประเภท%';
update public.help_faq set keywords = keywords || array['หาชื่อครูที่ลาไม่เจอ','ครูที่ลาไม่เจอ'] where id = 260;
