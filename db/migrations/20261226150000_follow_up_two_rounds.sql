-- two rounds of one term side by side: the page opens the newest round that is OPEN (else the newest), and a group's criteria are one set for the whole term
do $m$ declare s text; a text; begin
  s := pg_get_functiondef('public.fu_home(uuid)'::regprocedure); a := 'select * into v from public.fu_rounds order by split_part(term';
  if (length(s) - length(replace(s, a, ''))) / length(a) <> 1 then raise exception 'home'; end if;
  execute replace(s, a, 'select * into v from public.fu_rounds order by (open_score or open_time) desc, split_part(term');

  s := pg_get_functiondef('public.fu_criteria_set(uuid,text,numeric,numeric,numeric,numeric,numeric,numeric,numeric)'::regprocedure);
  a := 'values (p_round, p_dept, p_pre, p_mid, p_post, p_pre_full, p_mid_full, p_post_full, p_final_full, private.acad_name(auth.uid()))';
  if (length(s) - length(replace(s, a, ''))) / length(a) <> 1 then raise exception 'criteria'; end if;
  execute replace(s, a, 'select w.id, p_dept, p_pre, p_mid, p_post, p_pre_full, p_mid_full, p_post_full, p_final_full, private.acad_name(auth.uid()) from public.fu_rounds v join public.fu_rounds w on w.term = v.term where v.id = p_round');
end $m$;
