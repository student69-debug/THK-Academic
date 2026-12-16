-- จัดสอนแทน + แลกคาบ, part 2 (16 Dec 2026): arranging. Spec: docs/superpowers/specs/2026-12-16-substitute-swap-design.md
-- New-flow leaves (ss_leaves.form) are arranged only through ss_choose / ss_lock / ss_auto(leave, day, item); the old
-- ss_assign / ss_swap / ss_auto(date) refuse or skip them. Draft changes send no notices (publish does, part 3).

-- part 3 replaces this: what happens when a published form changes
create or replace function private.ss_after_edit(p_item uuid, p_old_user uuid) returns void
language plpgsql security definer set search_path = '' as $$ begin null; end $$;
revoke all on function private.ss_after_edit(uuid, uuid) from public, anon, authenticated;

create or replace function public.ss_leave_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid; v_user uuid := (p ->> 'user_id')::uuid;
  v_from date := (p ->> 'from_date')::date; v_to date := (p ->> 'to_date')::date;
  v_sk text := nullif(p ->> 'subject_kind', '');
  v_kind text := coalesce(nullif(p ->> 'kind', ''), case v_sk when 'personal' then 'personal' when 'duty' then 'duty' when 'study' then 'duty' end);
  v_form boolean := coalesce((p ->> 'form')::boolean, false);
  v_ways text[] := coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p -> 'ways', '[]')) x), '{}');
  v_note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
  v_today date := private.ss_today(); c record; v_old record; v_me text := private.ss_me(); n int; gone uuid[];
begin
  perform private.ss_need_arranger();
  select * into c from private.ss_term();
  if c.y is null then raise exception 'ยังไม่มีตารางสอนในระบบ' using errcode = 'P0002'; end if;
  if v_kind is null or v_kind not in ('sick', 'personal', 'duty', 'other') then raise exception 'เลือกประเภทการลา' using errcode = '22023'; end if;
  if v_sk is not null and v_sk not in ('duty', 'personal', 'study') then raise exception 'เลือกไปราชการ / ลากิจ / ศึกษาดูงาน' using errcode = '22023'; end if;
  if not v_ways <@ array['sub', 'swap', 'worksheet'] then raise exception 'แนวทางที่เลือกไม่ถูกต้อง' using errcode = '22023'; end if;
  if length(coalesce(p ->> 'order_no', '')) > 20 or length(coalesce(p ->> 'position', '')) > 100 or length(coalesce(p ->> 'rank', '')) > 100 then
    raise exception 'ข้อมูลหัวแบบฟอร์มยาวเกิน' using errcode = '22023'; end if;
  if v_from is null or v_to is null or v_to < v_from then raise exception 'ช่วงวันที่ไม่ถูกต้อง' using errcode = '22023'; end if;
  if v_from < v_today - 7 or v_to > v_today + 60 or v_to - v_from > 31 then raise exception 'บันทึกได้ตั้งแต่ 7 วันก่อนถึง 60 วันข้างหน้า ครั้งละไม่เกิน 31 วัน' using errcode = '22023'; end if;
  if length(coalesce(v_note, '')) > 300 then raise exception 'เหตุผลยาวเกิน 300 ตัวอักษร' using errcode = '22023'; end if;
  if v_id is not null then
    select * into v_old from public.ss_leaves where id = v_id for update;
    if not found or v_old.status <> 'active' then raise exception 'ไม่พบการลานี้ หรือถูกยกเลิกแล้ว' using errcode = 'P0002'; end if;
    v_user := v_old.user_id; v_form := v_old.form;
    if v_old.flow <> 'draft' and (v_from <> v_old.from_date or v_to <> v_old.to_date) then
      raise exception 'ประกาศแล้ว เปลี่ยนวันที่ไม่ได้ ให้ยกเลิกการลานี้แล้วบันทึกใหม่' using errcode = '22023'; end if;
  end if;
  if v_user is null or not exists (select 1 from public.tt_teachers n where n.year = c.y and n.term = c.t and n.confirmed and n.user_id = v_user) then
    raise exception 'ครูคนนี้ยังไม่ได้จับคู่ชื่อในตารางสอน (ตารางสอน → จับคู่ชื่อครู)' using errcode = '22023';
  end if;
  if exists (select 1 from public.ss_leaves l where l.user_id = v_user and l.status = 'active' and l.id is distinct from v_id
             and l.from_date <= v_to and l.to_date >= v_from) then
    raise exception 'ครูคนนี้มีการลาที่ซ้อนกับช่วงวันนี้อยู่แล้ว' using errcode = '23505';
  end if;
  if v_id is null then
    insert into public.ss_leaves (user_id, kind, from_date, to_date, note, by_user, by_name, form, subject_kind, order_no, order_date, position, rank, ways)
    values (v_user, v_kind, v_from, v_to, v_note, auth.uid(), v_me, v_form, v_sk, nullif(btrim(p ->> 'order_no'), ''), nullif(p ->> 'order_date', '')::date,
            nullif(btrim(p ->> 'position'), ''), nullif(btrim(p ->> 'rank'), ''), v_ways) returning id into v_id;
  else
    update public.ss_leaves set kind = v_kind, from_date = v_from, to_date = v_to, note = v_note,
      subject_kind = v_sk, order_no = nullif(btrim(p ->> 'order_no'), ''), order_date = nullif(p ->> 'order_date', '')::date,
      position = nullif(btrim(p ->> 'position'), ''), rank = nullif(btrim(p ->> 'rank'), ''), ways = v_ways where id = v_id;
    with x as (update public.ss_subs set status = 'cancelled', at = now(),
                 log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'cancel', 'by', v_me, 'from', sub_user))
               where leave_id = v_id and status <> 'cancelled' and (day < v_from or day > v_to) returning sub_user, status)
    select array_agg(distinct sub_user) filter (where sub_user is not null) into gone from x;
    update public.ss_subs set sub_user = null, kind = null, locked = false, swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null
      where leave_id = v_id and status = 'cancelled' and (day < v_from or day > v_to);
    if gone is not null and not v_form then
      perform private.push_notify(gone, 'จัดสอนแทน: ยกเลิกคาบสอนแทน', 'มีคาบสอนแทนของคุณถูกยกเลิก · แตะเพื่อดู', '#/sub/mine', 'sub-removed');
    end if;
  end if;
  insert into public.ss_subs (leave_id, day, period, grade, room, subject, place, orig_user, by_name)
  select v_id, d::date, s.period, s.grade, s.room, s.subject, s.place, v_user, v_me
    from generate_series(v_from, v_to, interval '1 day') d
    join public.tt_slots s on s.year = c.y and s.term = c.t and s.kind = 'class' and s.day = extract(isodow from d)::int
    join public.tt_teachers n on n.year = s.year and n.term = s.term and n.name = s.teacher and n.confirmed and n.user_id = v_user
   where extract(isodow from d) between 1 and 5
  on conflict (leave_id, day, period, grade, room) do update set status = 'waiting', kind = null, locked = false, at = now()
    where public.ss_subs.status = 'cancelled';
  select count(*) into n from public.ss_subs where leave_id = v_id and status <> 'cancelled';
  return jsonb_build_object('id', v_id, 'items', n);
end $$;

-- one row of a new-flow leave, locked with its leave
create or replace function private.ss_item_for_edit(p_id uuid) returns public.ss_subs
language plpgsql security definer set search_path = '' as $$
declare x public.ss_subs; v_lv uuid;
begin
  select leave_id into v_lv from public.ss_subs where id = p_id;
  perform 1 from public.ss_leaves l where l.id = v_lv and l.status = 'active' for update;
  if not found then raise exception 'ไม่พบรายการ หรือการลาถูกยกเลิกแล้ว' using errcode = 'P0002'; end if;
  select * into x from public.ss_subs where id = p_id for update;
  if x.status = 'cancelled' then raise exception 'รายการนี้ถูกยกเลิกแล้ว' using errcode = 'P0002'; end if;
  if not (select form from public.ss_leaves where id = v_lv) then raise exception 'การลานี้บันทึกแบบเดิม ใช้ตารางรายวันจัดครูแทน' using errcode = '22023'; end if;
  return x;
end $$;
revoke all on function private.ss_item_for_edit(uuid) from public, anon, authenticated;

create or replace function public.ss_choose(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare x public.ss_subs; v_me text := private.ss_me(); v_kind text := nullif(p ->> 'kind', ''); v_user uuid := nullif(p ->> 'user', '')::uuid;
  v_busy text; o record; v_note text := nullif(btrim(coalesce(p ->> 'note', '')), ''); v_flow text;
begin
  perform private.ss_need_arranger();
  x := private.ss_item_for_edit(p_id);
  if v_kind = 'sub' then
    if v_user is null or v_user = x.orig_user then raise exception 'เลือกครูผู้สอนแทน' using errcode = '22023'; end if;
    if not exists (select 1 from public.profiles pr where pr.id = v_user and pr.role not in ('pending', 'parent', 'security')) then
      raise exception 'ไม่พบบัญชีครูนี้' using errcode = '22023'; end if;
    v_busy := private.ss_busy(v_user, x.day, x.period, array[x.id]);
    if v_busy <> '' then raise exception '%', case v_busy when 'leave' then 'ครูคนนี้ลา / ไปราชการวันนั้น' when 'class' then 'ครูคนนี้ติดสอนตามตารางคาบนี้'
      when 'swap' then 'ครูคนนี้ติดสอนคาบที่แลกไว้' else 'ครูคนนี้ติดสอนแทนรายการอื่นคาบนี้' end using errcode = '23P01'; end if;
    update public.ss_subs set kind = 'sub', sub_user = v_user, status = 'assigned', note = null, locked = true,
      swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null, by_name = v_me, at = now(),
      log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'sub', 'by', v_me, 'to', v_user, 'from', x.sub_user)) where id = x.id;
  elsif v_kind = 'swap' then
    select * into o from private.ss_swap_options(x.id) so
      where so.user_id = v_user and so.swap_day = (p ->> 'swap_day')::date and so.swap_period = (p ->> 'swap_period')::int limit 1;
    if o.user_id is null then raise exception 'แลกคาบนี้ไม่ได้: ครูหรือคาบที่เลือกไม่ว่างแล้ว' using errcode = '23P01'; end if;
    update public.ss_subs set kind = 'swap', sub_user = o.user_id, status = 'assigned', note = null, locked = true,
      swap_day = o.swap_day, swap_period = o.swap_period, swap_grade = o.grade, swap_room = o.room, swap_subject = o.subject, by_name = v_me, at = now(),
      log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'swap', 'by', v_me, 'to', o.user_id, 'from', x.sub_user,
        'swap_day', o.swap_day, 'swap_period', o.swap_period)) where id = x.id;
  elsif v_kind = 'none' then
    if length(coalesce(v_note, '')) < 3 or length(v_note) > 200 then raise exception 'ระบุเหตุผล 3–200 ตัวอักษร' using errcode = '22023'; end if;
    update public.ss_subs set kind = 'none', sub_user = null, status = 'none', note = v_note, locked = true,
      swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null, by_name = v_me, at = now(),
      log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'none', 'by', v_me, 'note', v_note, 'from', x.sub_user)) where id = x.id;
  elsif v_kind is null then
    update public.ss_subs set kind = null, sub_user = null, status = 'waiting', note = null, locked = false,
      swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null, by_name = v_me, at = now(),
      log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'reset', 'by', v_me, 'from', x.sub_user)) where id = x.id;
  else raise exception 'ประเภทไม่ถูกต้อง' using errcode = '22023';
  end if;
  select l.flow into v_flow from public.ss_leaves l where l.id = x.leave_id;
  if v_flow <> 'draft' then perform private.ss_after_edit(x.id, x.sub_user); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.ss_lock(p_id uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare x public.ss_subs;
begin
  perform private.ss_need_arranger();
  x := private.ss_item_for_edit(p_id);
  update public.ss_subs set locked = coalesce(p_on, false) where id = x.id;
  return jsonb_build_object('ok', true);
end $$;

-- auto for a whole leave, one day, or one row; locked rows are never touched; no notice while draft
create or replace function public.ss_auto(p_leave uuid, p_day date default null, p_item uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare it record; v_me text := private.ss_me(); best uuid; o record; out jsonb := '[]'; v_flow text; v_form boolean;
begin
  perform private.ss_need_arranger();
  select flow, form into v_flow, v_form from public.ss_leaves where id = p_leave and status = 'active' for update;
  if not found then raise exception 'ไม่พบการลานี้ หรือถูกยกเลิกแล้ว' using errcode = 'P0002'; end if;
  if not v_form then raise exception 'การลานี้บันทึกแบบเดิม ใช้ตารางรายวันจัดครูแทน' using errcode = '22023'; end if;
  for it in select * from public.ss_subs s where s.leave_id = p_leave and s.status <> 'cancelled' and not s.locked
              and (p_day is null or s.day = p_day) and (p_item is null or s.id = p_item) order by s.day, s.period, s.grade, s.room for update loop
    best := null; o := null;
    select k.user_id into best from private.ss_rank2(it.id) k where k.busy = '' and k.has_tt limit 1;
    if best is not null then
      update public.ss_subs set kind = 'sub', sub_user = best, status = 'assigned', note = null,
        swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null, by_name = v_me, at = now(),
        log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'auto', 'by', v_me, 'to', best, 'from', it.sub_user)) where id = it.id;
      out := out || jsonb_build_array(jsonb_build_object('id', it.id, 'kind', 'sub', 'user', best));
    else
      select * into o from private.ss_swap_options(it.id) limit 1;
      if o.user_id is not null then
        update public.ss_subs set kind = 'swap', sub_user = o.user_id, status = 'assigned', note = null,
          swap_day = o.swap_day, swap_period = o.swap_period, swap_grade = o.grade, swap_room = o.room, swap_subject = o.subject, by_name = v_me, at = now(),
          log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'auto', 'by', v_me, 'to', o.user_id, 'from', it.sub_user,
            'swap_day', o.swap_day, 'swap_period', o.swap_period)) where id = it.id;
        out := out || jsonb_build_array(jsonb_build_object('id', it.id, 'kind', 'swap', 'user', o.user_id));
      else
        update public.ss_subs set kind = null, sub_user = null, status = 'waiting', note = null,
          swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null, by_name = v_me, at = now() where id = it.id;
        out := out || jsonb_build_array(jsonb_build_object('id', it.id, 'kind', null, 'reasons', private.ss_reasons(it.id)));
      end if;
    end if;
    if v_flow <> 'draft' then perform private.ss_after_edit(it.id, it.sub_user); end if;
  end loop;
  return jsonb_build_object('items', out);
end $$;

create or replace function public.ss_choices(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.ss_need_arranger();
  if not exists (select 1 from public.ss_subs where id = p_id) then raise exception 'ไม่พบรายการ' using errcode = 'P0002'; end if;
  return jsonb_build_object(
    'sub', coalesce((select jsonb_agg(to_jsonb(k)) from private.ss_rank2(p_id) k), '[]'),
    'swap', coalesce((select jsonb_agg(to_jsonb(o)) from private.ss_swap_options(p_id) o), '[]'),
    'reasons', private.ss_reasons(p_id),
    'max_run', (select max_run from public.ss_settings where id = 1));
end $$;

create or replace function public.ss_list(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 200 then raise exception 'ช่วงวันที่ไม่ถูกต้อง (ไม่เกิน 200 วัน)' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'leave_id', s.leave_id, 'day', s.day, 'period', s.period, 'grade', s.grade, 'room', s.room,
      'subject', s.subject, 'place', s.place, 'orig_user', s.orig_user, 'orig_name', coalesce(o.name, o.email), 'sub_user', s.sub_user,
      'sub_name', coalesce(t.name, t.email), 'status', s.status, 'note', s.note, 'by_name', s.by_name, 'at', s.at,
      'kind', s.kind, 'locked', s.locked, 'swap_day', s.swap_day, 'swap_period', s.swap_period, 'swap_grade', s.swap_grade, 'swap_room', s.swap_room,
      'swap_subject', s.swap_subject, 'form', l.form, 'flow', l.flow, 'signed_at', s.signed_at) order by s.day, s.period, s.grade, s.room)
    from public.ss_subs s join public.ss_leaves l on l.id = s.leave_id join public.profiles o on o.id = s.orig_user left join public.profiles t on t.id = s.sub_user
    where (s.day between p_from and p_to or (s.kind = 'swap' and s.swap_day between p_from and p_to)) and s.status <> 'cancelled'), '[]');
end $$;

create or replace function public.ss_leave_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.ss_need_arranger();
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'user_id', l.user_id, 'name', coalesce(p.name, p.email), 'kind', l.kind,
      'from_date', l.from_date, 'to_date', l.to_date, 'note', l.note, 'status', l.status, 'by_name', l.by_name, 'at', l.at,
      'form', l.form, 'flow', l.flow, 'subject_kind', l.subject_kind, 'order_no', l.order_no, 'order_date', l.order_date,
      'position', l.position, 'rank', l.rank, 'ways', to_jsonb(l.ways),
      'waiting', (select count(*) from public.ss_subs s where s.leave_id = l.id and s.status = 'waiting'),
      'items', (select count(*) from public.ss_subs s where s.leave_id = l.id and s.status <> 'cancelled')) order by l.from_date desc, l.at desc)
    from public.ss_leaves l join public.profiles p on p.id = l.user_id where l.to_date >= private.ss_today() - 120), '[]');
end $$;

-- old tools leave new-flow leaves alone (checked in-place patches)
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.ss_assign(uuid, uuid, text)'::regprocedure);
  n := replace(d, 'if not found or x.status = ''cancelled'' then raise exception ''ไม่พบรายการ หรือถูกยกเลิกแล้ว'' using errcode = ''P0002''; end if;',
    'if not found or x.status = ''cancelled'' then raise exception ''ไม่พบรายการ หรือถูกยกเลิกแล้ว'' using errcode = ''P0002''; end if;
  if (select form from public.ss_leaves where id = x.leave_id) then raise exception ''การลานี้จัดที่หน้าจัดคาบของการลา'' using errcode = ''22023''; end if;');
  if n = d then raise exception 'ss_assign: pattern not found'; end if;
  execute n;
  d := pg_get_functiondef('public.ss_swap(uuid, uuid)'::regprocedure);
  n := replace(d, 'select * into b from public.ss_subs where id = p_b for update;',
    'select * into b from public.ss_subs where id = p_b for update;
  if exists (select 1 from public.ss_leaves l where l.id in (a.leave_id, b.leave_id) and l.form) then raise exception ''การลานี้จัดที่หน้าจัดคาบของการลา'' using errcode = ''22023''; end if;');
  if n = d then raise exception 'ss_swap: pattern not found'; end if;
  execute n;
  d := pg_get_functiondef('public.ss_auto(date)'::regprocedure);
  n := replace(d, 'where s.day = p_day and s.status = ''waiting'' and l.status = ''active''', 'where s.day = p_day and s.status = ''waiting'' and l.status = ''active'' and not l.form');
  if n = d then raise exception 'ss_auto(date): pattern not found'; end if;
  execute n;
end $$;

revoke all on function public.ss_choose(uuid, jsonb), public.ss_lock(uuid, boolean), public.ss_auto(uuid, date, uuid), public.ss_choices(uuid) from public, anon;
grant execute on function public.ss_choose(uuid, jsonb), public.ss_lock(uuid, boolean), public.ss_auto(uuid, date, uuid), public.ss_choices(uuid) to authenticated;
