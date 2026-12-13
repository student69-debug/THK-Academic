-- THK-Academic: students get a notification for a new news of their grade (owner, 13 Dec 2026: "ทำแจ้งเตือนข่าวให้นักเรียนด้วย").
-- 1. push_subscribe: a student (role parent) may save a THK-Academic device (was staff only).
-- 2. acad_news_save: a NEW news with notify on also pushes the parent-role accounts linked to studying students of the chosen grades
--    (url #/news?id=…, THK-Academic devices only — push_notify routes #/news to the academic app; no Student Life notice).
do $$
declare v_src text;
  v_new text;
begin
  v_src := replace(pg_get_functiondef('public.push_subscribe(text, text, text, text, text)'::regprocedure), chr(13), '');
  v_new := replace(v_src, 'if p_app = ''academic'' and not coalesce(private.is_staff(), false) then',
                          'if p_app = ''academic'' and not (coalesce(private.is_staff(), false) or r = ''parent'') then');
  if v_new = v_src then raise exception 'push_subscribe patch did not apply'; end if;
  execute v_new;

  v_src := replace(pg_get_functiondef('public.acad_news_save(jsonb)'::regprocedure), chr(13), '');
  v_new := replace(v_src, '  return jsonb_build_object(''ok'', true, ''id'', v_id);',
    '  if v_new and coalesce((p->>''notify'')::boolean, false) and jsonb_array_length(coalesce(p->''aud_grades'', ''[]'')) > 0 then
    perform private.push_notify(array(select distinct l.user_id from public.parent_links l
        join public.students s on s.id = l.student_id join public.profiles pr on pr.id = l.user_id
       where pr.role = ''parent'' and s.status = ''studying''
         and s.grade in (select g::int from jsonb_array_elements_text(p->''aud_grades'') g)),
      ''ข่าวสารและประกาศ: '' || left(v_title, 80), left(regexp_replace(coalesce(p->>''body'', ''''), ''\s+'', '' '', ''g''), 120),
      ''#/news?id='' || v_id, ''news'');
  end if;
  return jsonb_build_object(''ok'', true, ''id'', v_id);');
  if v_new = v_src then raise exception 'acad_news_save patch did not apply'; end if;
  execute v_new;
end $$;
