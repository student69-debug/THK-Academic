-- THK-Academic: readability pass (ui-ux-pro-max), 11 Dec 2026
insert into public.help_faq (question, answer, keywords, active)
values ('THK-Academic ตัวหนังสือใหญ่ขึ้น หน้าตาเปลี่ยนไหม',
 'THK-Academic ปรับให้อ่านง่ายขึ้น: ตัวหนังสือ 16 px ตัวหนังสือสีจางเข้มขึ้น มีกรอบให้เห็นชัดเมื่อกดแป้น Tab การ์ดและปุ่มตอบสนองเมื่อชี้ สีพาสเทลและเมนูเหมือนเดิม ถ้าเห็นหน้าเดิมให้กด Ctrl+F5',
 array['THK-Academic','ตัวหนังสือใหญ่','อ่านง่าย','หน้าตาเปลี่ยน','กรอบโฟกัส'], true);
update public.help_faq set keywords = keywords || array['วิชาการ','หน้าวิชาการเปลี่ยน'] where question = 'THK-Academic ตัวหนังสือใหญ่ขึ้น หน้าตาเปลี่ยนไหม';
