-- THK-Academic: Student Life layout in this site's colours, 11 Dec 2026
update public.help_faq set answer = 'THK-Academic ใช้หน้าตาแบบเดียวกับ Student Life: เมนูด้านซ้ายสีน้ำเงิน แถบบนสีขาว การ์ดสีขาว ส่วนสีของเว็บ (น้ำเงิน ส้มอ่อน การ์ดสีพาสเทลหน้าแรก) และเมนูเหมือนเดิม ตัวหนังสือ 16 px มีกรอบให้เห็นชัดเมื่อกดแป้น Tab ถ้าเห็นหน้าเดิมให้กด Ctrl+F5',
  keywords = keywords || array['เหมือน Student Life','เมนูสีน้ำเงิน']
 where id = 322;
update public.help_faq set keywords = keywords || array['หน้าตาเหมือน','เมนูวิชาการ','สีน้ำเงิน','หน้าตา'] where id = 322;
