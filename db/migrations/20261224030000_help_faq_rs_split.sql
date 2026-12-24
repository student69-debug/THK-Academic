-- help bot: the research scoring window shows the PDF beside the score form on computers
update public.help_faq set
  answer = replace(answer, 'เปิดอ่าน PDF แล้วกดเลือกคะแนน', 'บนคอมพิวเตอร์หน้าต่างแบ่ง 2 ฝั่ง ซ้ายอ่านไฟล์งานวิจัย ขวาให้คะแนน (มือถือกดชื่อไฟล์เพื่อเปิดอ่าน) แล้วกดเลือกคะแนน'),
  keywords = keywords || array['อ่านงานวิจัยพร้อมให้คะแนน', 'หน้าต่างตรวจวิจัย', 'ไฟล์วิจัยอยู่ด้านซ้าย']
where id = 497 and answer not like '%แบ่ง 2 ฝั่ง%';
