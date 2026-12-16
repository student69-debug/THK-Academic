-- จัดสอนแทน + แลกคาบ: fixes from the AI team review (16 Dec 2026, .ai/1797396973611, owner: "แก้ทั้งหมดเลย")
-- 1 teacher+day advisory locks so two leaves cannot give one teacher the same period
-- 2 a swap partner on leave at the swap day is never offered / published
-- 3 undoing a swap is refused when the partner already took another cover at that slot
-- 4 auto / choose that change nothing keep the signatures
-- 5 "signed" needs no waiting rows   6 ss_sign checks the form revision   7 header edits after publish re-sign
-- 8 ss_form sends only the form fields   9 covers counted from the term start

-- 1. locks, always taken in sorted order (keys 'user:date')
create or replace function private.ss_lock_teachers(p_keys text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  for k in select distinct x from unnest(p_keys) x where x is not null order by 1 loop
    perform pg_advisory_xact_lock(hashtextextended('ss:' || k, 0));
  end loop;
end $$;
revoke all on function private.ss_lock_teachers(text[]) from public, anon, authenticated;

-- 9. term start from Student Life's app_settings.terms ('2/2569' -> {start}); fallback half a year
create or replace function private.ss_term_start() returns date
language sql stable security definer set search_path = '' as $$
  select coalesce((select (a.terms -> (a.term || '/' || a.year) ->> 'start')::date from public.app_settings a order by a.id limit 1),
                  (now() at time zone 'Asia/Bangkok')::date - 183) $$;
revoke all on function private.ss_term_start() from public, anon, authenticated;

-- 3. '' = this swap can be taken back; else why not
create or replace function private.ss_swap_undo_err(p_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when x.kind = 'swap' and x.status = 'assigned' and exists (
      select 1 from public.ss_subs y where y.id <> x.id and y.status = 'assigned' and (
        (y.sub_user = x.sub_user and y.day = x.swap_day and y.period = x.swap_period)
        or (y.orig_user = x.sub_user and y.kind = 'swap' and y.swap_day = x.swap_day and y.swap_period = x.swap_period)))
    then 'ยกเลิกแลกคาบนี้ไม่ได้: ครู' || coalesce((select coalesce(pr.name, pr.email) from public.profiles pr where pr.id = x.sub_user), '') ||
         ' ถูกจัดสอนแทน / แลกคาบอื่นในคาบ ' || x.swap_period || ' วันที่ ' || to_char(x.swap_day, 'DD/MM') || ' แล้ว ให้แก้รายการนั้นก่อน'
    else '' end
  from public.ss_subs x where x.id = p_id $$;
revoke all on function private.ss_swap_undo_err(uuid) from public, anon, authenticated;

-- 9. covers counted from the term start
create or replace function private.ss_rank2(p_id uuid)
returns table(user_id uuid, name text, dept text, same_dept boolean, busy text, periods_today int, run_if int, subs_term int, has_tt boolean, duty text)
language sql stable security definer set search_path = '' as $$
  with it as (select * from public.ss_subs where id = p_id),
  c as (select * from private.ss_term()),
  ts as (select private.ss_term_start() d),
  mx as (select max_run from public.ss_settings where id = 1),
  od as (select pp.dept from it join public.ss_people pp on pp.user_id = it.orig_user),
  ttn as (select n.user_id, n.name from public.tt_teachers n, c where n.year = c.y and n.term = c.t and n.confirmed and n.user_id is not null),
  ttp as (select distinct user_id from ttn),
  ppl as (select user_id from ttp union select sp.user_id from public.ss_people sp where sp.dept is not null),
  moved as (select x.sub_user u, x.swap_period p, x.swap_grade g, x.swap_room rm from public.ss_subs x, it
            where x.kind = 'swap' and x.status = 'assigned' and x.swap_day = it.day and x.id <> it.id),
  cls as (select ttn.user_id u, s.period p from public.tt_slots s cross join c cross join it join ttn on ttn.name = s.teacher
          where s.year = c.y and s.term = c.t and s.kind = 'class' and s.day = extract(isodow from it.day)::int
            and not exists (select 1 from moved m where m.u = ttn.user_id and m.p = s.period and m.g = s.grade and m.rm = s.room)),
  sb as (select x.sub_user u, x.period p from public.ss_subs x, it where x.day = it.day and x.status = 'assigned' and x.sub_user is not null and x.id <> it.id),
  sw as (select x.orig_user u, x.swap_period p from public.ss_subs x, it where x.kind = 'swap' and x.status = 'assigned' and x.swap_day = it.day and x.id <> it.id),
  lv as (select distinct l.user_id u from public.ss_leaves l, it where l.status = 'active' and it.day between l.from_date and l.to_date),
  allp as (select u, array_agg(distinct p order by p) ps from (select u, p from cls union select u, p from sb union select u, p from sw) z group by u),
  cnt as (select x.sub_user u, count(*)::int k from public.ss_subs x, it, ts where x.status = 'assigned' and x.sub_user is not null and x.id <> it.id
            and x.day >= ts.d group by x.sub_user),
  dut as (select ttn.user_id u, string_agg(distinct d.label, ', ') lb from public.tt_duties d cross join c cross join it join ttn on ttn.name = d.teacher
          where d.year = c.y and d.term = c.t and d.day = extract(isodow from it.day)::int and d.period = it.period group by ttn.user_id),
  r as (
    select u.user_id, coalesce(pr.name, pr.email) name, sp.dept,
      coalesce(sp.dept is not null and sp.dept = (select dept from od), false) same_dept,
      case when exists (select 1 from lv where lv.u = u.user_id) then 'leave'
           when exists (select 1 from cls where cls.u = u.user_id and cls.p = it.period) then 'class'
           when exists (select 1 from sb where sb.u = u.user_id and sb.p = it.period) then 'sub'
           when exists (select 1 from sw where sw.u = u.user_id and sw.p = it.period) then 'swap'
           else '' end busy,
      coalesce(a.ps, '{}') dp, it.period ip, coalesce(cn.k, 0) subs_term,
      exists (select 1 from ttp where ttp.user_id = u.user_id) has_tt, dut.lb duty
    from ppl u cross join it
    join public.profiles pr on pr.id = u.user_id and pr.role not in ('pending', 'parent', 'security')
    left join public.ss_people sp on sp.user_id = u.user_id
    left join allp a on a.u = u.user_id
    left join cnt cn on cn.u = u.user_id
    left join dut on dut.u = u.user_id
    where u.user_id <> it.orig_user)
  select r.user_id, r.name, r.dept, r.same_dept, r.busy, cardinality(r.dp), private.ss_run(r.dp || r.ip), r.subs_term, r.has_tt, r.duty
  from r
  order by (r.busy = '') desc, r.same_dept desc, (private.ss_run(r.dp || r.ip) > (select max_run from mx)) asc,
    cardinality(r.dp), private.ss_run(r.dp || r.ip), r.subs_term, r.name $$;
revoke all on function private.ss_rank2(uuid) from public, anon, authenticated;

-- 2. partner not on leave at the swap day
create or replace function private.ss_swap_options(p_id uuid)
returns table(user_id uuid, name text, dept text, subject text, swap_day date, swap_period int, grade int, room int, starts text, ends text)
language sql stable security definer set search_path = '' as $$
  with it as (select x.*, l.from_date, l.to_date from public.ss_subs x join public.ss_leaves l on l.id = x.leave_id where x.id = p_id),
  c as (select * from private.ss_term()),
  wk as (select (it.day - (extract(isodow from it.day)::int - 1))::date w from it),
  o as (
    select distinct n.user_id, s.subject, (wk.w + s.day - 1) d2, s.period p2, s.grade, s.room
    from it cross join c cross join wk
    join public.tt_slots s on s.year = c.y and s.term = c.t and s.kind = 'class' and s.grade = it.grade and s.room = it.room and s.day between 1 and 5
    join public.tt_teachers n on n.year = s.year and n.term = s.term and n.name = s.teacher and n.confirmed and n.user_id is not null and n.user_id <> it.orig_user
    where (wk.w + s.day - 1) >= (now() at time zone 'Asia/Bangkok')::date
      and (wk.w + s.day - 1) not between it.from_date and it.to_date)
  select o.user_id, coalesce(pr.name, pr.email), sp.dept, o.subject, o.d2, o.p2, o.grade, o.room, to_char(tp.starts, 'HH24:MI'), to_char(tp.ends, 'HH24:MI')
  from o cross join it cross join c
  join public.profiles pr on pr.id = o.user_id and pr.role not in ('pending', 'parent', 'security')
  left join public.ss_people sp on sp.user_id = o.user_id
  left join public.tt_periods tp on tp.year = c.y and tp.term = c.t and tp.period = o.p2
  where private.ss_busy(o.user_id, it.day, it.period, array[it.id]) = ''
    and private.ss_busy(it.orig_user, o.d2, o.p2, array[it.id]) = ''
    and not exists (select 1 from public.ss_leaves l where l.user_id = o.user_id and l.status = 'active' and o.d2 between l.from_date and l.to_date)
    and not exists (select 1 from public.ss_subs x where x.kind = 'swap' and x.status = 'assigned' and x.id <> it.id
      and x.sub_user = o.user_id and x.swap_day = o.d2 and x.swap_period = o.p2)
  order by o.d2, o.p2, 2 $$;
revoke all on function private.ss_swap_options(uuid) from public, anon, authenticated;

-- 1, 3, 4
create or replace function public.ss_choose(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare x public.ss_subs; v_me text := private.ss_me(); v_kind text := nullif(p ->> 'kind', ''); v_user uuid := nullif(p ->> 'user', '')::uuid;
  v_busy text; o record; v_note text := nullif(btrim(coalesce(p ->> 'note', '')), ''); v_flow text; v_err text;
  v_d2 date := nullif(p ->> 'swap_day', '')::date; v_p2 int := nullif(p ->> 'swap_period', '')::int;
begin
  perform private.ss_need_arranger();
  x := private.ss_item_for_edit(p_id);
  if v_kind is not null and v_kind not in ('sub', 'swap', 'none') then raise exception 'ประเภทไม่ถูกต้อง' using errcode = '22023'; end if;
  -- the same choice again: nothing changes, signatures stay
  if (v_kind = 'sub' and x.kind = 'sub' and x.status = 'assigned' and x.sub_user = v_user)
     or (v_kind = 'swap' and x.kind = 'swap' and x.status = 'assigned' and x.sub_user = v_user and x.swap_day = v_d2 and x.swap_period = v_p2)
     or (v_kind = 'none' and x.kind = 'none' and x.note is not distinct from v_note)
     or (v_kind is null and x.status = 'waiting' and x.kind is null) then
    if v_kind is not null then update public.ss_subs set locked = true where id = x.id; end if;
    return jsonb_build_object('ok', true, 'same', true);
  end if;
  v_err := private.ss_swap_undo_err(x.id);
  if v_err <> '' then raise exception '%', v_err using errcode = '23P01'; end if;
  if v_kind = 'sub' then
    if v_user is null or v_user = x.orig_user then raise exception 'เลือกครูผู้สอนแทน' using errcode = '22023'; end if;
    if not exists (select 1 from public.profiles pr where pr.id = v_user and pr.role not in ('pending', 'parent', 'security')) then
      raise exception 'ไม่พบบัญชีครูนี้' using errcode = '22023'; end if;
    perform private.ss_lock_teachers(array[v_user || ':' || x.day]);
    v_busy := private.ss_busy(v_user, x.day, x.period, array[x.id]);
    if v_busy <> '' then raise exception '%', case v_busy when 'leave' then 'ครูคนนี้ลา / ไปราชการวันนั้น' when 'class' then 'ครูคนนี้ติดสอนตามตารางคาบนี้'
      when 'swap' then 'ครูคนนี้ติดสอนคาบที่แลกไว้' else 'ครูคนนี้ติดสอนแทนรายการอื่นคาบนี้' end using errcode = '23P01'; end if;
    update public.ss_subs set kind = 'sub', sub_user = v_user, status = 'assigned', note = null, locked = true,
      swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null, by_name = v_me, at = now(),
      log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'sub', 'by', v_me, 'to', v_user, 'from', x.sub_user)) where id = x.id;
  elsif v_kind = 'swap' then
    perform private.ss_lock_teachers(array[v_user || ':' || x.day, x.orig_user || ':' || v_d2]);
    select * into o from private.ss_swap_options(x.id) so
      where so.user_id = v_user and so.swap_day = v_d2 and so.swap_period = v_p2 limit 1;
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
  else
    update public.ss_subs set kind = null, sub_user = null, status = 'waiting', note = null, locked = false,
      swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null, by_name = v_me, at = now(),
      log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'reset', 'by', v_me, 'from', x.sub_user)) where id = x.id;
  end if;
  select l.flow into v_flow from public.ss_leaves l where l.id = x.leave_id;
  if v_flow <> 'draft' then perform private.ss_after_edit(x.id, x.sub_user); end if;
  return jsonb_build_object('ok', true);
end $$;

-- 1, 3, 4: candidates locked and checked again; a row whose result is the same is left alone
create or replace function public.ss_auto(p_leave uuid, p_day date default null, p_item uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare it record; v_me text := private.ss_me(); best uuid; cand record; o record; out jsonb := '[]'; v_flow text; v_form boolean;
begin
  perform private.ss_need_arranger();
  select flow, form into v_flow, v_form from public.ss_leaves where id = p_leave and status = 'active' for update;
  if not found then raise exception 'ไม่พบการลานี้ หรือถูกยกเลิกแล้ว' using errcode = 'P0002'; end if;
  if not v_form then raise exception 'การลานี้บันทึกแบบเดิม ใช้ตารางรายวันจัดครูแทน' using errcode = '22023'; end if;
  for it in select * from public.ss_subs s where s.leave_id = p_leave and s.status <> 'cancelled' and not s.locked
              and (p_day is null or s.day = p_day) and (p_item is null or s.id = p_item) order by s.day, s.period, s.grade, s.room for update loop
    if private.ss_swap_undo_err(it.id) <> '' then
      out := out || jsonb_build_array(jsonb_build_object('id', it.id, 'kind', it.kind, 'user', it.sub_user, 'kept', true));
      continue;
    end if;
    best := null; o := null;
    for cand in select k.user_id from private.ss_rank2(it.id) k where k.busy = '' and k.has_tt limit 15 loop
      perform private.ss_lock_teachers(array[cand.user_id || ':' || it.day]);
      if private.ss_busy(cand.user_id, it.day, it.period, array[it.id]) = '' then best := cand.user_id; exit; end if;
    end loop;
    if best is not null then
      if not (it.kind = 'sub' and it.status = 'assigned' and it.sub_user = best) then
        update public.ss_subs set kind = 'sub', sub_user = best, status = 'assigned', note = null,
          swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null, by_name = v_me, at = now(),
          log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'auto', 'by', v_me, 'to', best, 'from', it.sub_user)) where id = it.id;
        if v_flow <> 'draft' then perform private.ss_after_edit(it.id, it.sub_user); end if;
      end if;
      out := out || jsonb_build_array(jsonb_build_object('id', it.id, 'kind', 'sub', 'user', best));
      continue;
    end if;
    select * into o from private.ss_swap_options(it.id) limit 1;
    if o.user_id is not null then
      perform private.ss_lock_teachers(array[o.user_id || ':' || it.day, it.orig_user || ':' || o.swap_day]);
      if private.ss_busy(o.user_id, it.day, it.period, array[it.id]) <> '' or private.ss_busy(it.orig_user, o.swap_day, o.swap_period, array[it.id]) <> '' then
        o := null;
      end if;
    end if;
    if o.user_id is not null then
      if not (it.kind = 'swap' and it.status = 'assigned' and it.sub_user = o.user_id and it.swap_day = o.swap_day and it.swap_period = o.swap_period) then
        update public.ss_subs set kind = 'swap', sub_user = o.user_id, status = 'assigned', note = null,
          swap_day = o.swap_day, swap_period = o.swap_period, swap_grade = o.grade, swap_room = o.room, swap_subject = o.subject, by_name = v_me, at = now(),
          log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'auto', 'by', v_me, 'to', o.user_id, 'from', it.sub_user,
            'swap_day', o.swap_day, 'swap_period', o.swap_period)) where id = it.id;
        if v_flow <> 'draft' then perform private.ss_after_edit(it.id, it.sub_user); end if;
      end if;
      out := out || jsonb_build_array(jsonb_build_object('id', it.id, 'kind', 'swap', 'user', o.user_id));
    else
      if not (it.status = 'waiting' and it.kind is null) then
        update public.ss_subs set kind = null, sub_user = null, status = 'waiting', note = null,
          swap_day = null, swap_period = null, swap_grade = null, swap_room = null, swap_subject = null, by_name = v_me, at = now() where id = it.id;
        if v_flow <> 'draft' then perform private.ss_after_edit(it.id, it.sub_user); end if;
      end if;
      out := out || jsonb_build_array(jsonb_build_object('id', it.id, 'kind', null, 'reasons', private.ss_reasons(it.id)));
    end if;
  end loop;
  return jsonb_build_object('items', out);
end $$;

-- 1, 2
create or replace function public.ss_publish(p_leave uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.ss_leaves; n int; x record; v text; u uuid; k int;
begin
  perform private.ss_need_arranger();
  select * into l from public.ss_leaves where id = p_leave and status = 'active' for update;
  if not found then raise exception 'ไม่พบการลานี้ หรือถูกยกเลิกแล้ว' using errcode = 'P0002'; end if;
  if not l.form then raise exception 'การลานี้บันทึกแบบเดิม ใช้ตารางรายวันจัดครูแทน' using errcode = '22023'; end if;
  if l.flow <> 'draft' then raise exception 'ประกาศไปแล้ว' using errcode = '22023'; end if;
  select count(*) into n from public.ss_subs where leave_id = p_leave and status = 'waiting';
  if n > 0 then raise exception 'ยังมีคาบรอจัด % คาบ จัดให้ครบหรือเลือกไม่จัดก่อนประกาศ', n using errcode = '22023'; end if;
  perform private.ss_lock_teachers(array(select s.sub_user || ':' || s.day from public.ss_subs s where s.leave_id = p_leave and s.status = 'assigned'
    union select s.orig_user || ':' || s.swap_day from public.ss_subs s where s.leave_id = p_leave and s.status = 'assigned' and s.kind = 'swap'));
  for x in select * from public.ss_subs where leave_id = p_leave and status = 'assigned' for update loop
    v := private.ss_busy(x.sub_user, x.day, x.period, array[x.id]);
    if v = '' and x.kind = 'swap' then
      v := private.ss_busy(x.orig_user, x.swap_day, x.swap_period, array[x.id]);
      if v = '' and exists (select 1 from public.ss_leaves z where z.user_id = x.sub_user and z.status = 'active' and x.swap_day between z.from_date and z.to_date) then
        v := 'leave'; end if;
    end if;
    if v <> '' then raise exception 'ประกาศไม่ได้: % คาบ % ม.%/% มีครูไม่ว่างแล้ว จัดคาบนี้ใหม่', to_char(x.day, 'DD/MM'), x.period, x.grade, x.room using errcode = '23P01'; end if;
  end loop;
  update public.ss_leaves set flow = 'published', published_at = now(), published_by = auth.uid(), rev = rev + 1 where id = p_leave;
  for u, k in select s.sub_user, count(*) from public.ss_subs s where s.leave_id = p_leave and s.status = 'assigned' group by s.sub_user loop
    perform private.push_notify(array[u], case when l.subject_kind is null then 'จัดสอนแทน: คุณมีคาบสอนแทน' else 'จัดสอนแทน: มีคาบให้ลงชื่อรับทราบ' end,
      'แทน / แลกคาบ ' || k || ' คาบ · แตะเพื่อดู', case when l.subject_kind is null then '#/sub/mine' else '#/sub/form/' || p_leave end,
      case when l.subject_kind is null then 'sub-assigned' else 'sub-sign' end);
  end loop;
  update public.ss_subs set notified_rev = l.rev + 1 where leave_id = p_leave and status = 'assigned';
  if l.subject_kind is not null then
    perform private.push_notify(array[l.user_id], 'จัดสอนแทน: ลงชื่อผู้ขออนุญาต', 'แบบจัดสอนแทน / แลกคาบ · แตะเพื่อลงชื่อ', '#/sub/form/' || p_leave, 'sub-sign');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- 3
create or replace function public.ss_leave_cancel(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me text := private.ss_me(); gone uuid[]; v_err text;
begin
  perform private.ss_need_arranger();
  perform 1 from public.ss_leaves where id = p_id and status = 'active' for update;
  if not found then raise exception 'ไม่พบการลานี้ หรือถูกยกเลิกแล้ว' using errcode = 'P0002'; end if;
  select e into v_err from (select private.ss_swap_undo_err(s.id) e from public.ss_subs s where s.leave_id = p_id and s.status = 'assigned' and s.kind = 'swap') z
    where e <> '' limit 1;
  if v_err is not null then raise exception '%', v_err using errcode = '23P01'; end if;
  update public.ss_leaves set status = 'cancelled' where id = p_id;
  with x as (update public.ss_subs set status = 'cancelled', at = now(),
               log = log || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'cancel', 'by', v_me, 'from', sub_user))
             where leave_id = p_id and status <> 'cancelled' returning sub_user)
  select array_agg(distinct sub_user) filter (where sub_user is not null) into gone from x;
  update public.ss_subs set sub_user = null where leave_id = p_id;
  if gone is not null then
    perform private.push_notify(gone, 'จัดสอนแทน: ยกเลิกคาบสอนแทน', 'มีคาบสอนแทนของคุณถูกยกเลิก · แตะเพื่อดู', '#/sub/mine', 'sub-removed');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- 3, 7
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
  v_ono text := nullif(btrim(p ->> 'order_no'), ''); v_odt date := nullif(p ->> 'order_date', '')::date;
  v_pos text := nullif(btrim(p ->> 'position'), ''); v_rank text := nullif(btrim(p ->> 'rank'), '');
  v_today date := private.ss_today(); c record; v_old record; v_me text := private.ss_me(); n int; gone uuid[]; v_err text; v_had boolean;
begin
  perform private.ss_need_arranger();
  select * into c from private.ss_term();
  if c.y is null then raise exception 'ยังไม่มีตารางสอนในระบบ' using errcode = 'P0002'; end if;
  if v_kind is null or v_kind not in ('sick', 'personal', 'duty', 'other') then raise exception 'เลือกประเภทการลา' using errcode = '22023'; end if;
  if v_sk is not null and v_sk not in ('duty', 'personal', 'study') then raise exception 'เลือกไปราชการ / ลากิจ / ศึกษาดูงาน' using errcode = '22023'; end if;
  if not v_ways <@ array['sub', 'swap', 'worksheet'] then raise exception 'แนวทางที่เลือกไม่ถูกต้อง' using errcode = '22023'; end if;
  if length(coalesce(v_ono, '')) > 20 or length(coalesce(v_pos, '')) > 100 or length(coalesce(v_rank, '')) > 100 then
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
    select e into v_err from (select private.ss_swap_undo_err(s.id) e from public.ss_subs s where s.leave_id = v_id and s.status = 'assigned'
      and s.kind = 'swap' and (s.day < v_from or s.day > v_to)) z where e <> '' limit 1;
    if v_err is not null then raise exception '%', v_err using errcode = '23P01'; end if;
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
    values (v_user, v_kind, v_from, v_to, v_note, auth.uid(), v_me, v_form, v_sk, v_ono, v_odt, v_pos, v_rank, v_ways) returning id into v_id;
  else
    update public.ss_leaves set kind = v_kind, from_date = v_from, to_date = v_to, note = v_note,
      subject_kind = v_sk, order_no = v_ono, order_date = v_odt, position = v_pos, rank = v_rank, ways = v_ways where id = v_id;
    -- 7. the printed header changed after publishing: every signature of the form header is asked again
    if v_old.flow <> 'draft' and (v_sk is distinct from v_old.subject_kind or v_ono is distinct from v_old.order_no or v_odt is distinct from v_old.order_date
        or v_pos is distinct from v_old.position or v_rank is distinct from v_old.rank or v_ways is distinct from v_old.ways or v_kind is distinct from v_old.kind) then
      v_had := exists (select 1 from public.ss_signs where leave_id = v_id and role = 'head');
      delete from public.ss_signs where leave_id = v_id;
      update public.ss_leaves set flow = 'published', rev = rev + 1 where id = v_id;
      if v_sk is not null then
        perform private.push_notify(array[v_user], 'จัดสอนแทน: แบบฟอร์มมีการแก้ ขอลงชื่อใหม่', 'แบบจัดสอนแทน / แลกคาบ · แตะเพื่อลงชื่อ', '#/sub/form/' || v_id, 'sub-sign');
      end if;
      if v_had then
        perform private.push_notify(private.ss_heads_of(v_id), 'จัดสอนแทน: แบบฟอร์มมีการแก้ ขอลงนามใหม่', 'แตะเพื่อดูแบบจัดสอนแทน', '#/sub/form/' || v_id, 'sub-sign');
      end if;
    end if;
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

-- 5, 6: the page sends the revision it shows; signing a changed form is refused; "signed" needs no waiting rows
drop function if exists public.ss_sign(uuid, text, uuid, text, text, text);
create or replace function public.ss_sign(p_leave uuid, p_role text, p_item uuid, p_decision text, p_note text, p_path text, p_rev int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.ss_leaves; v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_done boolean; v_me uuid := auth.uid();
begin
  if v_me is null or not coalesce(private.is_staff(), false) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into l from public.ss_leaves where id = p_leave for update;
  if not found then raise exception 'ไม่พบแบบฟอร์มนี้' using errcode = 'P0002'; end if;
  if p_rev is null or p_rev <> l.rev then raise exception 'แบบฟอร์มมีการแก้ไขหลังจากที่เปิดหน้านี้ โหลดหน้าใหม่แล้วตรวจอีกครั้งก่อนลงชื่อ' using errcode = '40001'; end if;
  if p_role not in ('row', 'requester', 'head', 'deputy') or not private.ss_sign_turn(p_leave, p_role, p_item, v_me) then
    raise exception 'ยังไม่ถึงลำดับลงชื่อของคุณ หรือคุณไม่ใช่ผู้ลงชื่อช่องนี้' using errcode = '42501'; end if;
  if p_path is null or p_path !~ ('^' || p_leave || '/' || case when p_role = 'row' then p_item::text else p_role end || '-[a-z0-9]{6,20}\.jpg$')
     or not private.acad_file_owned('ss-signs', p_path, v_me) then
    raise exception 'ไฟล์ลายมือชื่อไม่ถูกต้อง วาดลายมือชื่อแล้วกดบันทึกใหม่' using errcode = '22023'; end if;
  if p_role in ('head', 'deputy') then
    if p_decision is null or p_decision not in ('allow', 'other') then raise exception 'เลือกความเห็น' using errcode = '22023'; end if;
    if p_decision = 'other' and (v_note is null or length(v_note) < 3) then raise exception 'ระบุความเห็นอื่น 3–200 ตัวอักษร' using errcode = '22023'; end if;
    if length(coalesce(v_note, '')) > 200 then raise exception 'ระบุความเห็นอื่น 3–200 ตัวอักษร' using errcode = '22023'; end if;
  end if;
  if p_role = 'row' then
    update public.ss_subs set sign_path = p_path, signed_at = now() where id = p_item;
  else
    insert into public.ss_signs (leave_id, role, user_id, decision, note, sign_path)
    values (p_leave, p_role, v_me, case when p_role in ('head', 'deputy') then p_decision end, case when p_decision = 'other' then v_note end, p_path);
  end if;
  if p_role = 'requester' then
    perform private.push_notify(private.ss_heads_of(p_leave), 'จัดสอนแทน: แบบฟอร์มรอหัวหน้ากลุ่มสาระลงนาม', 'แตะเพื่อดูแบบจัดสอนแทน', '#/sub/form/' || p_leave, 'sub-sign');
  elsif p_role = 'head' then
    perform private.push_notify(array(select deputy_user from public.ss_settings where id = 1 and deputy_user is not null),
      'จัดสอนแทน: แบบฟอร์มรอรองผู้อำนวยการอนุญาต', 'แตะเพื่อดูแบบจัดสอนแทน', '#/sub/form/' || p_leave, 'sub-sign');
  end if;
  v_done := exists (select 1 from public.ss_signs where leave_id = p_leave and role = 'requester')
    and exists (select 1 from public.ss_signs where leave_id = p_leave and role = 'head')
    and exists (select 1 from public.ss_signs where leave_id = p_leave and role = 'deputy')
    and not exists (select 1 from public.ss_subs where leave_id = p_leave and status = 'waiting')
    and not exists (select 1 from public.ss_subs where leave_id = p_leave and status = 'assigned' and signed_at is null);
  if v_done then
    update public.ss_leaves set flow = 'signed' where id = p_leave;
    if l.by_user is not null then
      perform private.push_notify(array[l.by_user], 'จัดสอนแทน: แบบฟอร์มลงนามครบแล้ว', 'พิมพ์ได้ · แตะเพื่อดู', '#/sub/form/' || p_leave, 'sub-signed');
    end if;
  end if;
  return jsonb_build_object('ok', true, 'flow', case when v_done then 'signed' else l.flow end);
end $$;
revoke all on function public.ss_sign(uuid, text, uuid, text, text, text, int) from public, anon;
grant execute on function public.ss_sign(uuid, text, uuid, text, text, text, int) to authenticated;

-- 8. only what the form shows (no note, by_*, published_by)
do $$
declare d text := pg_get_functiondef('public.ss_form(uuid)'::regprocedure); n text;
begin
  n := replace(d, $q$'leave', to_jsonb(l) || jsonb_build_object($q$,
    $q$'leave', jsonb_build_object('id', l.id, 'user_id', l.user_id, 'kind', l.kind, 'subject_kind', l.subject_kind, 'from_date', l.from_date,
      'to_date', l.to_date, 'order_no', l.order_no, 'order_date', l.order_date, 'position', l.position, 'rank', l.rank, 'ways', l.ways,
      'flow', l.flow, 'rev', l.rev, 'form', l.form, 'status', l.status, 'published_at', l.published_at) || jsonb_build_object($q$);
  if n = d then raise exception 'ss_form patch: pattern not found'; end if;
  execute n;
end $$;

revoke all on function public.ss_choose(uuid, jsonb), public.ss_auto(uuid, date, uuid), public.ss_publish(uuid),
  public.ss_leave_cancel(uuid), public.ss_leave_save(jsonb) from public, anon;
grant execute on function public.ss_choose(uuid, jsonb), public.ss_auto(uuid, date, uuid), public.ss_publish(uuid),
  public.ss_leave_cancel(uuid), public.ss_leave_save(jsonb) to authenticated;
