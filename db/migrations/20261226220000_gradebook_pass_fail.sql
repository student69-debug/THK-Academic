-- subjects without credit (แนะแนว …) are ผ / มผ, not graded
do $m$ declare s text; a text := $q$q.flag not in ('ร', 'มส.')$q$; c text; begin
  select conname into c from pg_constraint where conrelid = 'public.fu_marks'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%flag%';
  execute format('alter table public.fu_marks drop constraint %I, add constraint fu_marks_flag_check check (flag in (''ร'', ''มส.'', ''ผ'', ''มผ''))', c);
  s := pg_get_functiondef('public.fu_book_save(jsonb)'::regprocedure);
  if (length(s) - length(replace(s, a, ''))) / length(a) <> 1 then raise exception 'save'; end if;
  execute replace(s, a, $q$q.flag not in ('ร', 'มส.', 'ผ', 'มผ')$q$);
end $m$;
insert into public.help_faq (question, answer, keywords)
select 'ปก ปพ.5 วิชาแนะแนว ไม่มีหน่วยกิต ผ่าน ไม่ผ่าน', 'วิชาที่ไม่มีหน่วยกิตหรือหน่วยกิต 0 (เช่น แนะแนว) สมุดคะแนน / ปพ.5 ใช้ผล ผ (ผ่าน) / มผ (ไม่ผ่าน) แทนเกรด · กด "ให้ผ่านทั้งห้อง" แล้วเปลี่ยนรายคนที่ไม่ผ่านเป็น มผ หรือกรอกคะแนนครบ 4 ช่วงรวม 100 ระบบให้ ผ เมื่อได้ตั้งแต่ 50 · ปกและ Excel เป็นแบบ ผ่าน (คน) ผ่าน (ร้อยละ) ไม่ผ่าน (คน) ไม่ผ่าน (ร้อยละ) ให้เอง · หน่วยกิตดูจากรายวิชา แก้ได้ที่แท็บ ตั้งค่า', array['หน่วยกิต 0','ไม่มีหน่วยกิต','ปกแนะแนว','ปพ.5 แนะแนว','ผ่านไม่ผ่าน','ให้ผ่านทั้งห้อง','มผ','วิชาแนะแนว']
where not exists (select 1 from public.help_faq where question = 'ปก ปพ.5 วิชาแนะแนว ไม่มีหน่วยกิต ผ่าน ไม่ผ่าน');
