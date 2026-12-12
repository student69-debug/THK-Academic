-- acad_history: log attached / deleted lesson-plan files (owner, 12 Dec 2026: "จะได้รู้ว่าใครทำอะไร หรือลบข้อมูลส่วนไหนไป").
-- Row deletes (ผู้ตรวจ, ผู้กำหนดเวลาส่ง, ผู้จัดสอนแทน, ผู้บริหาร (นิเทศ)) were already logged; files were not.
do $$
declare v text; n text;
begin
  v := pg_get_functiondef('private.acad_hist_trg()'::regprocedure);
  n := replace(v, E'  elsif t = ''lp_checkers'' then',
E'    if new.files is distinct from (case when tg_op = ''UPDATE'' then old.files end) then
      select string_agg(f->>''name'', '', '') into k from jsonb_array_elements(case when tg_op = ''UPDATE'' then coalesce(old.files, ''[]'') else ''[]'' end) f
       where not coalesce(new.files, ''[]'') @> jsonb_build_array(jsonb_build_object(''path'', f->>''path''));
      if k is not null then perform private.acad_log(''lp'', ''ลบไฟล์'', case new.kind when ''post'' then ''บันทึกหลังแผน'' else ''แผนการสอน'' end || '' · '' || coalesce(new.name, ''-'') || '' · ภาค '' || new.term || '' · '' || k, new.id::text); end if;
      select string_agg(f->>''name'', '', '') into k from jsonb_array_elements(coalesce(new.files, ''[]'')) f
       where tg_op = ''INSERT'' or not coalesce(old.files, ''[]'') @> jsonb_build_array(jsonb_build_object(''path'', f->>''path''));
      if k is not null then perform private.acad_log(''lp'', ''แนบไฟล์'', case new.kind when ''post'' then ''บันทึกหลังแผน'' else ''แผนการสอน'' end || '' · '' || coalesce(new.name, ''-'') || '' · ภาค '' || new.term || '' · '' || k, new.id::text); end if;
    end if;
  elsif t = ''lp_checkers'' then');
  if n = v then raise exception 'acad_hist_trg patch did not apply'; end if;
  execute n;
end $$;
drop trigger acad_history on public.lp_plans;
create trigger acad_history after insert or update on public.lp_plans for each row execute function private.acad_hist_trg();
