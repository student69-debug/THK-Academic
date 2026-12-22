update public.help_faq set keywords = keywords || array['แผนผ่าน','ผ่านต้องมี','ต้องมีกี่ข้อ','กี่ข้อถึงผ่าน','ไม่ผ่าน']
 where question = 'ตรวจแผนการสอนด้วยแบบบันทึกผลการตรวจสอบ 21 ข้อยังไง ผ่านกี่ข้อ';
update public.help_faq set keywords = keywords || array['ข้อไหนไม่มี','ข้อไหนไม่ผ่าน','ดูผลตรวจ','ไม่มีข้อไหน']
 where question = 'ดูผลตรวจแผนการสอน พิมพ์แบบบันทึกผลการตรวจสอบยังไง';
