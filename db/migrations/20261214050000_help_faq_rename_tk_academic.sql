-- owner, 14 Dec 2026: "เปลี่ยนชื่อ เป็น TK-Academic" (URL / repo stay THK-Academic). Applied with apply_migration (help_faq_rename_tk_academic + help_faq_tk_academic_answer) + one keyword update.
update public.help_faq set
  question = replace(question, 'THK-Academic', 'TK-Academic'),
  answer = replace(answer, 'THK-Academic', 'TK-Academic')
where question like '%THK-Academic%' or answer like '%THK-Academic%';
insert into public.help_faq (question, answer, keywords, active)
values ('TK-Academic คืออะไร เข้ายังไง',
 'TK-Academic (เดิมชื่อ THK-Academic) คือเว็บงานวิชาการของโรงเรียน: นิเทศบรรยากาศห้องเรียน ตารางสอน จัดสอนแทน แผนการสอน ข่าวสารและประกาศ ปฏิทิน TK Online Classroom · เข้าที่ https://student69-debug.github.io/THK-Academic/ ด้วยบัญชีเดียวกับ Student Life (ครูใช้อีเมล / Google ส่วนนักเรียนใช้แท็บ "นักเรียน" รหัสนักเรียน + เลขประจำตัวประชาชน) · เปลี่ยนแค่ชื่อ ลิงก์ บัญชี และข้อมูลเหมือนเดิม',
 array['TK-Academic','THK-Academic','เว็บวิชาการ','เปลี่ยนชื่อ','เข้าเว็บวิชาการ','คืออะไร','ลิงก์เว็บวิชาการ','ลิงก์เว็บวิชาการ อยู่ไหน','เว็บวิชาการอยู่ไหน'], true);
