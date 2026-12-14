-- Timetable 2/2569 update: the school's PDFs stamped 11 ธ.ค. 2569 (นักเรียน.pdf / ครู.pdf).
-- Compared with the 30 พ.ย. version cell by cell: 5 classes changed, and ม.6/24 (in both PDFs, missed by the first load) is added.
-- One DO block: the SQL Editor does not keep a temp table between separate statements (first run: 42P01 tt_new does not exist).
-- Data only. Teacher = the printed short name (tt_teachers keys); every name here already exists.
do $$
begin
create temp table tt_new (grade int, room int, day int, period int, kind text, subject text, teacher text, place text);
insert into tt_new values
-- ม.2/15 จันทร์
(2,15,1,5,'class','ง พฐ','ณัฐจรี','113'),
(2,15,1,7,'activity','ค้นคว้าอิสระ',null,null),
(2,15,1,8,'class','คณิต พฐ','ฐิตินันท์','112'),
-- ม.4/8 อังคาร / พุธ / พฤหัสบดี
(4,8,2,3,'class','คณิต พฐ','ณิชาภัทร','831'),
(4,8,3,2,'class','ง พฐ','สายใจ','ฝึกงาน7'),
(4,8,3,3,'class','อ.อาชีพ','วริศ','114'),
(4,8,3,4,'activity','ค้นคว้าอิสระ',null,null),
(4,8,4,8,'class','อ.พฐ','อัจฉรพร','236'),
-- ม.4/17 จันทร์
(4,17,1,1,'activity','ค้นคว้าอิสระ',null,null),
(4,17,1,7,'class','คณิต พฐ','ณิชาภัทร','ชค.02'),
-- ม.4/19 พุธ (จันทร์ คาบ 9 ถูกลบด้านล่าง)
(4,19,3,1,'class','ชีววิทยา','ชฎาภรณ์','633'),
(4,19,3,4,'class','อ.อ่าน','จิรวัฒน์','346'),
-- ม.5/4 จันทร์ / พุธ
(5,4,1,1,'class','คณิต พต','ณิชาภัทร','846'),
(5,4,3,2,'class','ประวัติ','พีระวิชญ์','823'),
-- ม.6/24 ทั้งสัปดาห์
(6,24,1,0,'homeroom',null,null,null),(6,24,1,1,'activity','ค้นคว้าอิสระ',null,null),(6,24,1,2,'class','M basic','Angela','361'),(6,24,1,3,'break',null,null,null),
(6,24,1,4,'class','STEM','Maricris','358'),(6,24,1,5,'class','STEM','Maricris','358'),(6,24,1,6,'class','IELTS','Zander','361'),(6,24,1,7,'class','E Basic','Zander','361'),(6,24,1,8,'class','ท.พฐ','สุพัตรา','361'),
(6,24,2,0,'homeroom',null,null,null),(6,24,2,1,'activity','ค้นคว้าอิสระ',null,null),(6,24,2,2,'class','สังคม พฐ','ทวีชัย','361'),(6,24,2,3,'break',null,null,null),
(6,24,2,4,'class','E Basic','Zander','361'),(6,24,2,5,'class','ท.พฐ','สุพัตรา','361'),(6,24,2,6,'class','ETS','Lee','361'),(6,24,2,7,'class','M basic','Angela','361'),(6,24,2,8,'class','TCP','Deon','814'),
(6,24,3,0,'homeroom',null,null,null),(6,24,3,1,'class','E Basic','Zander','361'),(6,24,3,2,'class','สังคม พฐ','ทวีชัย','361'),(6,24,3,3,'break',null,null,null),
(6,24,3,4,'class','ETS','Lee','361'),(6,24,3,5,'class','พละ','ธนากร','สนาม2'),(6,24,3,6,'class','E Read','Zander','361'),(6,24,3,7,'class','แนะแนว','สุพัตรา','361'),(6,24,3,8,'activity','ชุมนุม',null,null),
(6,24,4,0,'homeroom',null,null,null),(6,24,4,1,'class','ICT','Thanako','121'),(6,24,4,2,'class','ICT','Thanako','121'),(6,24,4,3,'break',null,null,null),
(6,24,4,4,'class','ETS','Lee','361'),(6,24,4,5,'class','STEM','Maricris','358'),(6,24,4,6,'class','E Read','Zander','361'),(6,24,4,7,'activity','ประชุมระดับ',null,'โดม'),(6,24,4,8,'activity','ค้นคว้าอิสระ',null,null),
(6,24,5,0,'homeroom',null,null,null),(6,24,5,1,'activity','J/C',null,'361'),(6,24,5,2,'activity','J/C',null,'361'),(6,24,5,3,'break',null,null,null),
(6,24,5,4,'class','E Basic+','Zander','361'),(6,24,5,5,'class','M basic+','Angela','361'),(6,24,5,6,'class','IELTS','Zander','361'),(6,24,5,7,'class','สุข','วิริทธิพล','361'),(6,24,5,8,'activity','ค้นคว้าอิสระ',null,null);

delete from public.tt_slots s using tt_new n
 where s.year = 2569 and s.term = 2 and (s.grade, s.room, s.day, s.period) = (n.grade, n.room, n.day, n.period);
delete from public.tt_slots where year = 2569 and term = 2 and grade = 4 and room = 19 and day = 1 and period = 9;
insert into public.tt_slots (year, term, grade, room, day, period, kind, subject, teacher, place)
 select 2569, 2, grade, room, day, period, kind, subject, teacher, place from tt_new;

-- teacher_subjects ('tt:%' rows) follow the slots of confirmed names
perform private.tt_sync(2569, 2);
drop table tt_new;
end $$;

select count(*) as slots, count(distinct (grade, room)) as classes from public.tt_slots where year = 2569 and term = 2;
