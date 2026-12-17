-- ROLLBACK of no_retryable_errcode: puts errcode 40001 back in the 12 functions (brings back PostgREST's endless retry; use only if PT409 breaks something)
do $m$
declare f text; d text; n text;
begin
  foreach f in array array['public.discipline_mark(jsonb)', 'public.discipline_review(uuid,jsonb)', 'public.discipline_save(jsonb)', 'public.flag_save(jsonb)',
    'public.hr_dev_save(text,jsonb)', 'public.hr_intern_news_save(jsonb)', 'public.hr_intern_save(jsonb)', 'public.hr_person_save(jsonb)', 'public.hr_record_save(jsonb)',
    'public.lp_check(uuid,boolean,text)', 'public.mx_results_save(uuid,jsonb,boolean)', 'public.ss_sign(uuid,text,uuid,text,text,text,integer)'] loop
    d := pg_get_functiondef(f::regprocedure);
    n := regexp_replace(d, $$errcode(\s*)=(\s*)'PT409'$$, $$errcode\1=\2'40001'$$, 'g');
    if n = d then raise exception 'no change in %', f; end if;
    execute n;
  end loop;
end $m$;
