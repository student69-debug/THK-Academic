insert into public.help_faq (question, answer, keywords, active) values
 ('TK Online Classroom ลิงก์กลุ่ม LINE ของห้องเรียนดูได้ที่ไหน',
  'THK-Academic → เมนู TK Online Classroom (หมวดงานวิชาการ) มีการ์ดทุกห้อง ค้นหาด้วยเลขห้อง เช่น 1/4 หรือชื่อครูที่ปรึกษา กด "เข้ากลุ่ม" เพื่อเปิดกลุ่ม LINE หรือ "คัดลอก" เพื่อส่งลิงก์ให้นักเรียน หน้านี้เปิดได้เฉพาะครู / บุคลากร นักเรียนไม่เห็น',
  array['TK Online Classroom','ห้องเรียนออนไลน์','ลิงก์กลุ่มไลน์','กลุ่ม LINE ห้อง','ลิงก์ไลน์ห้อง','เข้ากลุ่มไลน์','คัดลอกลิงก์','THK-Academic','เว็บวิชาการ'], true),
 ('TK Online Classroom ครูที่ปรึกษาใส่ลิงก์กลุ่ม LINE ของห้องยังไง',
  'THK-Academic → TK Online Classroom → การ์ดห้องของคุณ (มีป้าย "ห้องของฉัน") → กด "ใส่ลิงก์" หรือ "แก้" → วางลิงก์เชิญเข้ากลุ่ม (ใน LINE: เปิดกลุ่ม → เชิญ → คัดลอกลิงก์) → บันทึก ลิงก์ต้องขึ้นต้นด้วย https://line.me/ เว้นว่างแล้วบันทึก = ลบลิงก์ แก้ได้เฉพาะครูที่ปรึกษาของห้องนั้นและผู้ดูแล THK-Academic ทุกการแก้บันทึกในประวัติการเปลี่ยนแปลง',
  array['ใส่ลิงก์ไลน์','แก้ลิงก์กลุ่ม','เพิ่มลิงก์ห้อง','ลิงก์กลุ่ม LINE','ห้องเรียนออนไลน์','TK Online Classroom','ครูที่ปรึกษา','ใส่ลิงก์ไม่ได้','รออัปเดต'], true);
-- keywords (run after the insert, 12 Dec 2026)
update public.help_faq set keywords = keywords || array['ลิงก์ไลน์ห้อง','คัดลอกลิงก์ไลน์','ส่งลิงก์ให้นักเรียน','ลิงก์กลุ่มห้อง'] where question = 'TK Online Classroom ลิงก์กลุ่ม LINE ของห้องเรียนดูได้ที่ไหน';
update public.help_faq set keywords = keywords || array['ห้องรออัปเดต','ขึ้นรออัปเดต','ยังไม่มีลิงก์'] where question = 'TK Online Classroom ครูที่ปรึกษาใส่ลิงก์กลุ่ม LINE ของห้องยังไง';
