-- THK-Academic menu "นิเทศห้องเรียน" renamed "นิเทศบรรยากาศห้องเรียน" (11 Dec 2026)
update public.help_faq
   set answer = replace(answer, 'นิเทศห้องเรียน', 'นิเทศบรรยากาศห้องเรียน'),
       keywords = keywords || array['นิเทศบรรยากาศห้องเรียน']
 where id in (239, 243) and answer like '%นิเทศห้องเรียน%';
