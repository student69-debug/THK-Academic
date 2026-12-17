-- no_retryable_errcode (17 Dec 2026, owner: "ทำข้อ 1 และ 2 เลย" after the performance audit reports/perf-audit-2026-12-17.md)
-- A function that raises errcode 40001 (serialization_failure) makes PostgREST retry the whole request by itself, forever,
-- when the condition never changes (e.g. discipline_mark on a check that was already sent): 85k errors a day from one stuck
-- request, ~7 API connections held, CPU 100% since 15 Dec 2026. Every such raise now uses PT409 = HTTP 409, same message,
-- no retry. Checked replace: raises if a function did not change. Rollback: 20261217020000_no_retryable_errcode.rollback.sql
do $m$
declare r record; d text; n text; c int := 0;
begin
  for r in select p.oid from pg_proc p join pg_namespace s on s.oid = p.pronamespace
           where p.prokind = 'f' and s.nspname not in ('pg_catalog','information_schema') and s.nspname not like 'pg\_%'
             and p.prosrc ~ $$errcode\s*=\s*'40001'$$ loop
    d := pg_get_functiondef(r.oid);
    n := regexp_replace(d, $$errcode(\s*)=(\s*)'40001'$$, $$errcode\1=\2'PT409'$$, 'g');
    if n = d then raise exception 'no change in %', r.oid::regprocedure; end if;
    execute n;
    c := c + 1;
  end loop;
  if c < 12 then raise exception 'expected at least 12 functions, patched %', c; end if;
  if exists (select 1 from pg_proc p where p.prosrc ~ $$errcode\s*=\s*'40001'$$) then raise exception '40001 still raised somewhere'; end if;
end $m$;
