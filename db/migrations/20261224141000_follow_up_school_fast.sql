-- the first version joined all reports to all rows (17 s with a full school); now one index lookup per report
create or replace function public.fu_school(p_round uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_staff() and private.fu_all(), false) then raise exception 'เฉพาะงานวัดผลและผู้บริหาร' using errcode = '42501'; end if;
  return jsonb_build_object(
    'groups', (select coalesce(jsonb_agg(to_jsonb(g)), '[]') from public.fu_groups g where g.round_id = p_round),
    'reports', (select coalesce(jsonb_agg(to_jsonb(r) - array['user_id', 'round_id', 'updated_at', 'sent_at', 'note', 'passed_name', 'passed_at', 'credit'] || jsonb_build_object('user', r.user_id, 'rows',
        (select coalesce(jsonb_agg(to_jsonb(w) - 'report_id' order by w.grade, w.room, w.no nulls last, w.student_id), '[]') from public.fu_rows w where w.report_id = r.id)) order by r.dept, r.name, r.code), '[]')
      from public.fu_reports r where r.round_id = p_round and r.status in ('sent', 'passed')));
end $$;
