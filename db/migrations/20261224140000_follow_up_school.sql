-- TK Follow Up to Success, part 3: งานวัดผล receives or returns the group reports, whole-school summary, history of every round
alter table public.fu_groups add column received_name text, add column received_at timestamptz;

drop function public.fu_group_action(uuid, text, text, text, text);
-- p_comment = the group's comment (submit) or the reason (return); p_seen = the updated_at the page showed (receive / return)
create function public.fu_group_action(p_round uuid, p_dept text, p_kind text, p_action text, p_comment text default null, p_seen timestamptz default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare g public.fu_groups; v public.fu_rounds; v_wait int; v_ok int; v_me text := private.acad_name(auth.uid()); v_kind text := case p_kind when 'score' then 'คะแนน' else 'เวลาเรียน' end; v_to uuid[]; v_note text := nullif(btrim(coalesce(p_comment, '')), '');
  v_url text := '#/fu?tab=group&dept=' || replace(p_dept, ' ', '%20') || '&k=' || p_kind || '&r=' || p_round; v_office boolean := p_action in ('receive', 'return');
begin
  if auth.uid() is null or not private.fu_manages(p_dept) or p_kind is null or p_kind not in ('score', 'time') then raise exception 'เฉพาะหัวหน้ากลุ่มสาระ / วัดผลกลุ่มสาระนี้' using errcode = '42501'; end if;
  if v_office and not coalesce(private.acad_menu('fu'), false) then raise exception 'เฉพาะงานวัดผล' using errcode = '42501'; end if;
  if length(coalesce(v_note, '')) > 1000 then raise exception 'ข้อความยาวเกิน 1000 ตัวอักษร' using errcode = '22023'; end if;
  select * into v from public.fu_rounds where id = p_round for update;   -- one at a time with saves of this round
  if not found then raise exception 'ไม่พบรอบนี้' using errcode = 'P0002'; end if;
  select * into g from public.fu_groups where round_id = p_round and dept = p_dept and kind = p_kind for update;
  if v_office and p_seen is distinct from g.updated_at then raise exception 'รายงานกลุ่มนี้เพิ่งเปลี่ยน โหลดหน้าใหม่แล้วตรวจอีกครั้ง' using errcode = 'PT409'; end if;
  if p_action = 'submit' and coalesce(g.status, 'open') in ('open', 'returned') then
    select count(*) filter (where status = 'sent'), count(*) filter (where status = 'passed') into v_wait, v_ok from public.fu_reports where round_id = p_round and dept = p_dept and kind = p_kind;
    if v_wait > 0 then raise exception 'ยังมีรายงานรอตรวจ % ฉบับ ตรวจให้ครบก่อน', v_wait using errcode = '22023'; end if;
    if v_ok = 0 then raise exception 'ยังไม่มีรายงานที่ตรวจผ่าน' using errcode = '22023'; end if;
    insert into public.fu_groups (round_id, dept, kind, status, comment, sent_name, sent_at) values (p_round, p_dept, p_kind, 'sent', v_note, v_me, now())
    on conflict (round_id, dept, kind) do update set status = 'sent', comment = excluded.comment, sent_name = excluded.sent_name, sent_at = now(), note = null, received_name = null, received_at = null, updated_at = clock_timestamp();
    v_to := array(select m.user_id from public.acad_menu_admins m where m.menu = 'fu');
    if cardinality(v_to) = 0 then v_to := array(select p.id from public.profiles p where coalesce((p.app_access->>'acad_admin')::boolean, false) and p.staff_status = 'active'); end if;
    perform private.push_notify(v_to, 'TK Follow Up: กลุ่มสาระส่งรายงานแล้ว', p_dept || ' · ' || v_kind || ' · ' || v_ok || ' ฉบับ', v_url, 'fu-group');
  elsif p_action = 'recall' and g.status = 'sent' then
    update public.fu_groups set status = 'open', sent_at = null, updated_at = clock_timestamp() where round_id = p_round and dept = p_dept and kind = p_kind;
  elsif p_action = 'receive' and g.status = 'sent' then
    update public.fu_groups set status = 'received', received_name = v_me, received_at = now(), note = null, updated_at = clock_timestamp() where round_id = p_round and dept = p_dept and kind = p_kind;
  elsif p_action = 'return' and g.status in ('sent', 'received') then
    if length(coalesce(v_note, '')) < 3 then raise exception 'ใส่เหตุผลที่ส่งกลับ' using errcode = '22023'; end if;
    update public.fu_groups set status = 'returned', note = v_note, received_name = null, received_at = null, updated_at = clock_timestamp() where round_id = p_round and dept = p_dept and kind = p_kind;
  else raise exception 'ทำรายการนี้ไม่ได้ โหลดหน้าใหม่' using errcode = 'PT409'; end if;
  if v_office then
    perform private.push_notify(array(select h.user_id from public.ss_heads h where h.dept = p_dept union select s.user_id from public.fu_staff s where s.dept = p_dept),
      case p_action when 'receive' then 'TK Follow Up: งานวัดผลรับรายงานกลุ่มแล้ว' else 'TK Follow Up: งานวัดผลส่งรายงานกลุ่มกลับ' end,
      p_dept || ' · ' || v_kind || case p_action when 'return' then ' · ' || left(v_note, 120) else '' end, v_url, 'fu-group');
  end if;
  perform private.acad_log('fu', case p_action when 'submit' then 'ส่งรายงานกลุ่มสาระ' when 'recall' then 'ดึงรายงานกลุ่มกลับ' when 'receive' then 'งานวัดผลรับรายงานกลุ่ม' else 'งานวัดผลส่งรายงานกลุ่มกลับ' end, p_dept || ' · ' || v_kind || ' · ครั้งที่ ' || v.no || ' ภาค ' || v.term, p_round::text);
  return jsonb_build_object('ok', true);
end $$;

-- whole school, one round: every report that a teacher has sent, with its students
create function public.fu_school(p_round uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_staff() and private.fu_all(), false) then raise exception 'เฉพาะงานวัดผลและผู้บริหาร' using errcode = '42501'; end if;
  return jsonb_build_object(
    'groups', (select coalesce(jsonb_agg(to_jsonb(g)), '[]') from public.fu_groups g where g.round_id = p_round),
    'reports', (select coalesce(jsonb_agg(to_jsonb(r) - array['user_id', 'round_id', 'updated_at', 'sent_at', 'note', 'passed_name', 'passed_at', 'credit'] || jsonb_build_object('user', r.user_id, 'rows', coalesce(w.rows, '[]')) order by r.dept, r.name, r.code), '[]')
      from public.fu_reports r left join (select x.report_id, jsonb_agg(to_jsonb(x) - 'report_id' order by x.grade, x.room, x.no nulls last, x.student_id) rows
        from public.fu_rows x join public.fu_reports y on y.id = x.report_id where y.round_id = p_round group by 1) w on w.report_id = r.id
      where r.round_id = p_round and r.status in ('sent', 'passed')));
end $$;

-- every round side by side (counts only): the whole school (p_dept null) or one group
create function public.fu_history(p_dept text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_staff() and case when p_dept is null then private.fu_all() else private.fu_reads(p_dept) end, false) then raise exception 'เฉพาะกลุ่มสาระที่คุณดูแล' using errcode = '42501'; end if;
  return (with r as (select id, round_id, kind from public.fu_reports where status in ('sent', 'passed') and (p_dept is null or dept = p_dept)),
    s as (select r.round_id, w.student_id, count(*) filter (where r.kind = 'score') sc, count(*) filter (where r.kind = 'time') tm from r join public.fu_rows w on w.report_id = r.id group by 1, 2)
    select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'term', v.term, 'no', v.no,
        'reports', (select count(*) from r where r.round_id = v.id),
        'received', (select count(*) from public.fu_groups g where g.round_id = v.id and g.status = 'received' and (p_dept is null or g.dept = p_dept)),
        'score', a.score, 'score_n', a.score_n, 'time', a.time, 'time_n', a.time_n, 'both', a.both, 'any', a.any)
      order by split_part(v.term, '/', 2) desc, split_part(v.term, '/', 1) desc, v.no desc), '[]')
    from public.fu_rounds v cross join lateral (select count(*) filter (where sc > 0) score, coalesce(sum(sc), 0) score_n, count(*) filter (where tm > 0) time, coalesce(sum(tm), 0) time_n,
      count(*) filter (where sc > 0 and tm > 0) both, count(*) "any" from s where s.round_id = v.id) a);
end $$;

create or replace function public.acad_todo() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ev', public.ev_todo(),
    'fu', (select count(*) from public.fu_reports r where r.status = 'sent' and r.dept = any (private.fu_my_depts())),
    'back', (select count(*) from public.fu_reports r where r.status = 'returned' and r.user_id = auth.uid()),
    'fug', case when coalesce(private.acad_menu('fu'), false) then (select count(*) from public.fu_groups g where g.status = 'sent') else 0 end,
    'fugb', (select count(*) from public.fu_groups g where g.status = 'returned' and g.dept = any (private.fu_my_depts()))) $$;

revoke all on function public.fu_group_action(uuid, text, text, text, text, timestamptz), public.fu_school(uuid), public.fu_history(text) from public, anon;
grant execute on function public.fu_group_action(uuid, text, text, text, text, timestamptz), public.fu_school(uuid), public.fu_history(text) to authenticated;
