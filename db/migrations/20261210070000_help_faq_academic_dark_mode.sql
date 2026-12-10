-- THK-Academic dark mode (10 Dec 2026): one help answer + keywords (applied as help_faq_academic_dark_mode + _keywords)
insert into public.help_faq (question, answer, keywords, active) values
('เปิดโหมดมืดใน THK-Academic ยังไง',
 'กดปุ่มรูปพระจันทร์ที่แถบบนของ THK-Academic (ข้างกระดิ่ง หรือมุมขวาบนของหน้าเข้าสู่ระบบ) หน้าจอจะเป็นโหมดมืด กดรูปดวงอาทิตย์เพื่อกลับเป็นโหมดสว่าง ระบบจำค่าไว้ในเครื่องนั้น (มือถือกับคอมพิวเตอร์ตั้งแยกกัน) เอกสารที่พิมพ์และใบนิเทศ A4 ยังเป็นกระดาษสีขาวเสมอ',
 array['โหมดมืด','dark mode','ธีมมืด','พื้นหลังดำ','แสบตา','พระจันทร์','เปลี่ยนสี','THK-Academic','โหมดสว่าง'], true);
update public.help_faq set keywords = keywords || array['มืด','สว่าง','dark','สีมืด','ตาลาย']
where question = 'เปิดโหมดมืดใน THK-Academic ยังไง';
