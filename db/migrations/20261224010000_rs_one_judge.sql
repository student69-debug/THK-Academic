-- วิจัยในชั้นเรียน: one judge per work (owner, 24 Dec 2026). The first judge who saves closes the work for the others;
-- a judge gets only the works still waiting in their กลุ่มสาระ + the works they scored; admins / executives get everyone + who scored.
create unique index rs_scores_one_judge on public.rs_scores (work_id);

do $$
declare s text; n text;
begin
  s := replace(pg_get_functiondef('public.rs_score_save(uuid, jsonb, text)'::regprocedure), chr(13), '');
  n := replace(s, $x$  select * into t from public.rs_terms where term = w.term;$x$,
$x$  if exists (select 1 from public.rs_scores s where s.work_id = p_work and s.judge_id <> auth.uid()) then
    raise exception 'มีกรรมการท่านอื่นตรวจเรื่องนี้เสร็จแล้ว โหลดหน้าใหม่' using errcode = 'PT409'; end if;
  select * into t from public.rs_terms where term = w.term;$x$);
  if n = s then raise exception 'rs_score_save pattern not found'; end if;
  execute n;

  s := replace(pg_get_functiondef('public.rs_overview(text)'::regprocedure), chr(13), '');
  n := replace(s, $x$           'scores', case when me.all_ok$x$,
$x$           'judge_id', (select s.judge_id from public.rs_scores s where s.work_id = w.id),
           'judge', (select s.judge_name from public.rs_scores s where s.work_id = w.id),
           'scores', case when me.all_ok$x$);
  if n = s then raise exception 'rs_overview columns pattern not found'; end if;
  s := n;
  n := replace(s, $x$(me.all_ok or x.dept in (select dept from depts))$x$,
$x$(me.all_ok
     or (x.dept in (select dept from depts) and w.status = 'sent' and not exists (select 1 from public.rs_scores s where s.work_id = w.id))
     or exists (select 1 from public.rs_scores s where s.work_id = w.id and s.judge_id = me.u))$x$);
  if n = s then raise exception 'rs_overview where pattern not found'; end if;
  execute n;
end $$;
