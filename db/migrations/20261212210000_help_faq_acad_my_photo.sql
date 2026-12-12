insert into public.help_faq (question, answer, keywords, active) values (
  'THK-Academic เปลี่ยนรูปโปรไฟล์ของฉันได้ที่ไหน',
  'กดรูป (หรือวงกลมตัวอักษร) ที่มุมขวาบนของ THK-Academic → เลือกรูป (ถ่ายใหม่หรือจากคลังภาพ) → บันทึกรูป ระบบตัดเป็นสี่เหลี่ยมจัตุรัสตรงกลาง ลบรูปได้ที่ปุ่ม "ลบรูปของฉัน" รูปนี้เป็นรูปเดียวกับใน Student Life บุคลากรในระบบเห็น นักเรียน / ผู้ปกครองไม่เห็น',
  array['รูปโปรไฟล์','เปลี่ยนรูป','รูปของฉัน','ใส่รูป','ลบรูป','รูปมุมขวาบน','THK-Academic','เว็บวิชาการ'],
  true);
-- keywords (applied as help_faq_acad_my_photo_keywords)
update public.help_faq set keywords = keywords || array['เว็บวิชาการเปลี่ยนรูป','วิชาการ','รูปโปรไฟล์เว็บวิชาการ'] where question = 'THK-Academic เปลี่ยนรูปโปรไฟล์ของฉันได้ที่ไหน';
