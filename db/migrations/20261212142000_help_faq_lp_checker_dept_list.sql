-- help bot: checker select lists only the group's teachers (applied 12 Dec 2026)
update public.help_faq set answer = replace(answer, 'เลือกครูให้แต่ละกลุ่มสาระ', 'แต่ละกลุ่มสาระมีช่อง "+ เลือกครูกลุ่ม…" ซึ่งแสดงเฉพาะครูในกลุ่มนั้น')
where question = 'ใครเป็นคนตรวจแผนการสอน ตั้งผู้ตรวจยังไง' and answer like '%เลือกครูให้แต่ละกลุ่มสาระ%';
