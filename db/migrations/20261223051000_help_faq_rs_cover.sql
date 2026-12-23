-- help bot: cover page link + report form download (applied 23 Dec 2026)
insert into public.help_faq (question, answer, keywords) values ('สร้างหน้าปกงานวิจัยในชั้นเรียนด้วย Canva ยังไง',
 'TK-Academic → วิจัยในชั้นเรียน → แท็บ ลิงก์สร้างหน้าปก → กด "เปิดแบบหน้าปกใน Canva" · ทำสำเนาก่อนแก้ (เมนู ไฟล์ → ทำสำเนา) อย่าแก้ในไฟล์ต้นฉบับ เพราะครูทุกคนใช้ไฟล์เดียวกัน · แก้ชื่อเรื่อง ชื่อผู้วิจัย วิทยฐานะ ดาวน์โหลดเป็น PDF แล้วรวมเป็นหน้าแรกของเล่ม · ผู้ดูแลเปลี่ยนลิงก์ได้ที่แท็บ ตั้งค่า',
 array['หน้าปก','หน้าปกวิจัย','สร้างหน้าปก','ทำหน้าปก','canva','แคนวา']);
update public.help_faq set answer = replace(answer, 'ดาวน์โหลดฟอร์มเล่มงานวิจัย / หน้าปกได้ด้านบน', 'ดาวน์โหลดแบบฟอร์มเล่มรายงานวิจัย (Word / PDF) ได้ด้านบน หน้าปกอยู่ที่แท็บ ลิงก์สร้างหน้าปก'),
 keywords = array_remove(keywords, 'หน้าปกวิจัย') || array['แบบฟอร์มเล่ม','ดาวน์โหลดแบบฟอร์มวิจัย','ฟอร์มเล่มวิจัย'] where id = 496;
update public.help_faq set keywords = array['แบบประเมิน','พิมพ์แบบประเมิน','ระดับคุณภาพ','qr','ยอดเยี่ยม','ดีมาก'] where id = 500;
update public.help_faq set keywords = keywords || array['เล่มรายงานวิจัย','ดาวน์โหลดแบบฟอร์มเล่ม'] where id = 496;
