-- a corrected subject (code, name, credit) reaches the reports AND the score books already made: the credit decides grade or ผ / มผ
do $m$ declare s text; a text := $q$update public.fu_reports set code = c.code, course = c.name where course_id = c.id and (code, course) is distinct from (c.code, c.name);$q$; begin
  s := pg_get_functiondef('public.fu_course_save(text,text,numeric,uuid,text,text)'::regprocedure);
  if (length(s) - length(replace(s, a, ''))) / length(a) <> 1 then raise exception 'course'; end if;
  execute replace(s, a, $q$update public.fu_reports set code = c.code, course = c.name, credit = c.credit where course_id = c.id and (code, course, credit) is distinct from (c.code, c.name, c.credit);
    update public.fu_books set code = c.code, course = c.name, credit = c.credit where course_id = c.id and (code, course, credit) is distinct from (c.code, c.name, c.credit);$q$);
end $m$;
