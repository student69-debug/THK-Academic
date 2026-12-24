-- help bot: people selects open a search window (js/findselect.js)
insert into public.help_faq (question, answer, keywords)
select 'ค้นหาชื่อครูตอนเลือกครูใน TK-Academic ทำยังไง', 'TK-Academic: กดช่องเลือกครู (เช่น เพิ่มผู้ดูแลเมนู เพิ่มกรรมการวิจัย เพิ่มผู้ตรวจแผน ครูผู้ลา จับคู่ชื่อครู) จะมีหน้าต่างรายชื่อขึ้นมา พิมพ์บางส่วนของชื่อหรือนามสกุลในช่องค้นหา แล้วกดชื่อที่ต้องการ · ปิดโดยไม่เลือกให้กด ✕', array['พิมพ์ค้นหาครู','ช่องเลือกครู','รายชื่อครูยาว','หาชื่อครูไม่เจอ','เลือกครูยาก']
where not exists (select 1 from public.help_faq where question = 'ค้นหาชื่อครูตอนเลือกครูใน TK-Academic ทำยังไง');
