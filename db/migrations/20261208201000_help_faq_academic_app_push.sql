-- Help bot: THK-Academic as an installed app with its own notifications (8 Dec 2026).
insert into public.help_faq (question, answer, keywords, active) values
('ติดตั้ง THK-Academic เป็นแอปบนมือถือ / คอมพิวเตอร์ได้ไหม',
 'ได้ เปิด https://student69-debug.github.io/THK-Academic/ · Android / คอมพิวเตอร์ (Chrome, Edge): เมนูเบราว์เซอร์ → "ติดตั้งแอป" หรือ "เพิ่มลงในหน้าจอหลัก" · iPhone / iPad: เปิดใน Safari → ปุ่มแชร์ → "เพิ่มไปยังหน้าจอโฮม" · จะได้ไอคอน THK-Academic แยกจาก Student Life ใช้บัญชีเดียวกัน',
 array['ติดตั้ง','THK-Academic','วิชาการ','แอป','หน้าจอโฮม','ไอคอน','ลงแอป'], true),
('เปิดการแจ้งเตือน THK-Academic ยังไง ได้แจ้งเตือนเรื่องอะไร',
 'หน้าแรกของ THK-Academic มีแถบ "รับการแจ้งเตือนบนเครื่องนี้" → กด "เปิดการแจ้งเตือน" → อนุญาต ระบบส่งแจ้งเตือนทดสอบให้ 1 ครั้ง แล้วแถบหายไป · แจ้งเรื่อง: ห้องที่ปรึกษาของคุณถูกนิเทศพบเรื่องต้องปรับปรุง และเมื่อเรื่องที่คุณนิเทศได้แก้ไขแล้ว · iPhone ต้องเพิ่มไปยังหน้าจอโฮมแล้วเปิดจากไอคอน THK-Academic ก่อน (iOS 16.4 ขึ้นไป)',
 array['แจ้งเตือน','THK-Academic','วิชาการ','นิเทศ','เปิดการแจ้งเตือน','เด้ง'], true),
('ลงทั้ง Student Life และ THK-Academic จะได้แจ้งเตือนซ้ำ 2 ครั้งไหม',
 'ไม่ซ้ำ ระบบส่งแต่ละเรื่องไปแอปเดียว: เรื่องนิเทศ / ตารางสอน ไปที่แอป THK-Academic (ถ้าเครื่องไหนเปิดการแจ้งเตือน THK-Academic ไว้) เรื่องอื่นทั้งหมด (ขออนุญาตออก ห้องพยาบาล พฤติกรรม ฯลฯ) ไปที่ Student Life · ถ้ายังไม่ได้เปิดการแจ้งเตือนใน THK-Academic เรื่องนิเทศยังเด้งที่ Student Life เหมือนเดิม กดแล้วพาไปหน้าวิชาการ',
 array['ซ้ำ','สองแอป','2 แอป','THK-Academic','Student Life','แจ้งเตือน','ทั้งสองแอป'], true);
-- help_faq_academic_app_push_keywords (applied separately): "ลงแอปวิชาการในมือถือยังไง" hit the general phone answer
update public.help_faq set keywords = keywords || array['แอปวิชาการ','ลงแอปวิชาการ','วิชาการในมือถือ','มือถือ'] where question = 'ติดตั้ง THK-Academic เป็นแอปบนมือถือ / คอมพิวเตอร์ได้ไหม';
