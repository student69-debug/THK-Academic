-- rollback of 20261217100000_acad_review_fixes: the page keeps working on the 4-arg mx_results_save (p_was_pub only adds a check);
-- drop the two batch functions (the page falls back only if js is rolled back too).
drop function if exists public.acad_member_apply(uuid[], uuid[]);
drop function if exists public.tt_teacher_set_many(integer, integer, jsonb);
do $m$
declare src text; a text := $x$coalesce(new.name, '') || ' · ' || coalesce(new.email, '') || ' · ลงทะเบียนแล้ว$x$; b text := $x$coalesce(new.name, '') || ' · ลงทะเบียนแล้ว$x$;
begin
  select replace(prosrc, chr(13), '') into src from pg_proc where oid = 'private.acad_member_auto()'::regprocedure;
  if position(a in src) = 0 then raise exception 'pattern not found'; end if;
  execute format('create or replace function private.acad_member_auto() returns trigger language plpgsql security definer set search_path = '''' as %L', replace(src, a, b));
end $m$;
