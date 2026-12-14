-- Help bot: teacher timetable shows every printed cell (14 Dec 2026). Step 1 (insert) was applied with apply_migration;
-- step 2 (merge into the older answer about scouts / clubs / homeroom, then drop the new row) runs with private/tt_duties_install.sql.
insert into public.help_faq (question, answer, keywords, active)
select 'ตารางสอนตามครูใน THK-Academic ทำไมมีโฮมรูม ลส.นน. ชุมนุม PLC แล้ว',
 'ตั้งแต่ 14 ธ.ค. 2569 เมนู ตารางสอน → ตารางสอนตามครู แสดงทุกช่องเหมือนตารางสอนครูที่พิมพ์ (ฉบับ 11 ธ.ค. 2569): คาบสอน และงานอื่น ๆ เช่น โฮมรูม วิชาการ กิจการนักเรียน ลส.นน. ประชุมระดับ ชุมนุม PLC (คาบ 10–11) เลือกเสรี มธ. J/C ห้องแผน พร้อมสถานที่ ครูบางคนที่ชื่อต้นซ้ำกับครูอีกคน (ตารางพิมพ์แค่ชื่อต้น) ระบบยังแยกไม่ได้ จึงแสดงแบบเดิม (เดาจากตารางนักเรียน) ถ้าช่องไหนไม่ตรงกับตารางที่พิมพ์ แจ้งผู้ดูแล THK-Academic',
 array['ตารางสอนครู','ตารางสอนตามครู','โฮมรูม','PLC','ลส.นน.','ชุมนุม','ประชุมระดับ','วิชาการ','กิจการนักเรียน','เลือกเสรี','ช่องงาน','คาบ 10','คาบ 11','ตารางครูไม่ครบ'], true
where not exists (select 1 from public.help_faq where question = 'ตารางสอนตามครูใน THK-Academic ทำไมมีโฮมรูม ลส.นน. ชุมนุม PLC แล้ว');
update public.help_faq o set answer = n.answer,
  keywords = (select array_agg(distinct k) from unnest(o.keywords || n.keywords || array['ตารางไม่ครบ','ไม่ครบเหมือนที่พิมพ์','คาบลส.นน.','ลส.นน.ของครู','PLC']) k)
from public.help_faq n
where o.question = 'ตารางสอนตามครูแสดงลูกเสือ ชุมนุม โฮมรูมไหม'
  and n.question = 'ตารางสอนตามครูใน THK-Academic ทำไมมีโฮมรูม ลส.นน. ชุมนุม PLC แล้ว';
delete from public.help_faq where question = 'ตารางสอนตามครูใน THK-Academic ทำไมมีโฮมรูม ลส.นน. ชุมนุม PLC แล้ว'
  and exists (select 1 from public.help_faq where question = 'ตารางสอนตามครูแสดงลูกเสือ ชุมนุม โฮมรูมไหม');
-- step 3 (applied 14 Dec 2026, help_faq_tt_duties_keywords): "ทำไมตารางสอนของครูไม่ครบเหมือนที่พิมพ์" 0.36 → 0.70
update public.help_faq set keywords = (select array_agg(distinct k) from unnest(keywords || array['ตารางสอนของครูไม่ครบ','ไม่ครบเหมือนที่พิมพ์','ตารางสอนไม่ครบ','เหมือนที่พิมพ์']) k)
where question = 'ตารางสอนตามครูแสดงลูกเสือ ชุมนุม โฮมรูมไหม';
