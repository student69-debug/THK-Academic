-- narrower keywords so "วิจัย" alone does not pull every research question to one answer
update public.help_faq set keywords = array['วิจัยในชั้นเรียน','ส่งงานวิจัย','ส่งวิจัย','แนบวิจัย','ฟอร์มวิจัย','หน้าปกวิจัย','pdfวิจัย'] where question = 'ส่งงานวิจัยในชั้นเรียนยังไง (TK-Academic)';
update public.help_faq set keywords = array['ให้คะแนนวิจัย','ตรวจวิจัย','ประเมินวิจัย','แบบประเมินวิจัย','กรรมการให้คะแนน'] where question = 'กรรมการให้คะแนนงานวิจัยในชั้นเรียนตรงไหน';
update public.help_faq set keywords = array['ผลวิจัย','คะแนนวิจัย','ดูคะแนนวิจัย','คะแนนงานวิจัย','ประกาศผลวิจัย','สรุปผลวิจัย','รายงานวิจัย','วิจัยเฉลี่ย','เมื่อไร'] where question = 'คะแนนงานวิจัยในชั้นเรียนคิดยังไง ดูผลได้เมื่อไร';
update public.help_faq set keywords = array['ตั้งค่าวิจัย','ตั้งกรรมการ','กรรมการตรวจวิจัย','เพิ่มภาคเรียน','ภาคเรียนวิจัย','ข้อประเมินวิจัย','แบบฟอร์มวิจัย'] where question = 'ผู้ดูแลตั้งค่าวิจัยในชั้นเรียน เพิ่มภาคเรียน ข้อประเมิน กรรมการ ตรงไหน';
