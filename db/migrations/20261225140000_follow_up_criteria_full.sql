-- the group's checkers set the full score too; what the group has set decides the type, the full score and the criterion of every report
alter table public.fu_criteria add column pre_full numeric(6,2) check (pre_full > 0 and pre_full <= 500), add column mid_full numeric(6,2) check (mid_full > 0 and mid_full <= 500);
drop function public.fu_criteria_set(uuid, text, numeric, numeric);
create function public.fu_criteria_set(p_round uuid, p_dept text, p_pre numeric, p_mid numeric, p_pre_full numeric default null, p_mid_full numeric default null) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.fu_manages(p_dept) then raise exception 'เฉพาะหัวหน้ากลุ่มสาระนี้หรืองานวัดผล' using errcode = '42501'; end if;
  if p_pre not between 1 and 100 or p_mid not between 1 and 100 then raise exception 'เกณฑ์เป็นร้อยละ 1–100' using errcode = '22023'; end if;
  if p_pre_full <= 0 or p_pre_full > 500 or p_mid_full <= 0 or p_mid_full > 500 then raise exception 'คะแนนเต็มต้องมากกว่า 0 และไม่เกิน 500' using errcode = '22023'; end if;
  insert into public.fu_criteria (round_id, dept, pre_pct, mid_pct, pre_full, mid_full, by_name) values (p_round, p_dept, p_pre, p_mid, p_pre_full, p_mid_full, private.acad_name(auth.uid()))
  on conflict (round_id, dept) do update set pre_pct = excluded.pre_pct, mid_pct = excluded.mid_pct, pre_full = excluded.pre_full, mid_full = excluded.mid_full, by_name = excluded.by_name, at = now();
  perform private.acad_log('fu', 'ตั้งเกณฑ์การประกันคะแนน', p_dept || ' · ก่อนเรียน เต็ม ' || coalesce(p_pre_full::text, '-') || ' เกณฑ์ ' || coalesce(p_pre::text, '-') || '% · กลางภาค เต็ม ' || coalesce(p_mid_full::text, '-') || ' เกณฑ์ ' || coalesce(p_mid::text, '-') || '%', p_round::text);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.fu_criteria_set(uuid, text, numeric, numeric, numeric, numeric) from public, anon;
grant execute on function public.fu_criteria_set(uuid, text, numeric, numeric, numeric, numeric) to authenticated;

do $m$ declare s text; x text[]; pairs text[][] := array[
  [$q$    select * into k from public.fu_criteria where round_id = v.id and dept = v_dept;
$q$, ''],
  [$q$    v_type := p->>'score_type';$q$, $q$    select * into k from public.fu_criteria where round_id = v.id and dept = v_dept;
    v_type := case when num_nonnulls(k.pre_pct, k.pre_full, k.mid_pct, k.mid_full) = 0 then p->>'score_type' when num_nonnulls(k.mid_pct, k.mid_full) = 0 then 'pre' when num_nonnulls(k.pre_pct, k.pre_full) = 0 then 'mid' else 'both' end;$q$],
  [$q$pf := private.fu_n(p, 'pre_full', 500);$q$, $q$pf := coalesce(k.pre_full, private.fu_n(p, 'pre_full', 500));$q$],
  [$q$mf := private.fu_n(p, 'mid_full', 500);$q$, $q$mf := coalesce(k.mid_full, private.fu_n(p, 'mid_full', 500));$q$]]; i int;
begin
  s := pg_get_functiondef('public.fu_report_save(jsonb)'::regprocedure);
  for i in 1..4 loop
    if (length(s) - length(replace(s, pairs[i][1], ''))) / length(pairs[i][1]) <> 1 then raise exception 'save %', i; end if;
    s := replace(s, pairs[i][1], pairs[i][2]);
  end loop;
  execute s;
  s := pg_get_functiondef('public.fu_home(uuid)'::regprocedure);
  if (length(s) - length(replace(s, $q$'mid_pct', c.mid_pct)$q$, ''))) / length($q$'mid_pct', c.mid_pct)$q$) <> 1 then raise exception 'home'; end if;
  execute replace(s, $q$'mid_pct', c.mid_pct)$q$, $q$'mid_pct', c.mid_pct, 'pre_full', c.pre_full, 'mid_full', c.mid_full)$q$);
end $m$;
