-- นิเทศการจัดการเรียนรู้, round 2 (owner, 25 Dec 2026): a teacher asks to be supervised, accept / other time / refuse / cancel, appointments with reminders.
-- Not compulsory: direct supervision works as before. A request or an appointment never counts as supervised; only a confirmed form does.
create table public.ns_requests (
  id uuid primary key default gen_random_uuid(), term text not null references public.ns_rounds (term),
  user_id uuid not null, name text not null, dept text not null, by_user uuid not null, by_name text not null, level text not null check (level in ('exec', 'head', 'peer')),
  code text not null default '', course text not null check (length(course) between 1 and 150), grade int not null check (grade between 1 and 6), room int not null check (room between 1 and 99), place text,
  day date not null, starts time not null, ends time not null, note text,
  status text not null default 'waiting' check (status in ('waiting', 'proposed', 'accepted', 'rejected', 'cancelled', 'done')),
  alt jsonb, alt_by uuid, reason text, visit_id uuid, log jsonb not null default '[]', at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (user_id <> by_user), check (ends > starts), check ((status = 'proposed') = (alt is not null))
);
create unique index ns_requests_one_open on public.ns_requests (term, user_id, by_user) where status in ('waiting', 'proposed', 'accepted');
create index ns_requests_by on public.ns_requests (by_user, status);
create index ns_requests_user on public.ns_requests (user_id, status);
create index ns_requests_day on public.ns_requests (day) where status = 'accepted';
alter table public.ns_requests enable row level security;
revoke all on public.ns_requests from public, anon, authenticated;
create trigger zz_readonly_guard before insert or update or delete on public.ns_requests for each statement execute function private.readonly_guard();
create table private.ns_reminded (request_id uuid not null references public.ns_requests (id) on delete cascade, what text not null check (what in ('day', 'hour')), starts timestamptz not null, at timestamptz not null default now(), primary key (request_id, what, starts));
alter table private.ns_reminded enable row level security;
revoke all on private.ns_reminded from public, anon, authenticated;

create function private.ns_when(p_day date, p_s time, p_e time) returns text language sql immutable set search_path = '' as $$
  select to_char(p_day, 'DD/MM/') || (extract(year from p_day)::int + 543) || ' ' || to_char(p_s, 'HH24:MI') || '–' || to_char(p_e, 'HH24:MI') || ' น.' $$;
-- whose answer the request waits for
create function private.ns_turn(q public.ns_requests) returns uuid language sql immutable set search_path = '' as $$
  select case q.status when 'waiting' then q.by_user when 'proposed' then case when q.alt_by = q.user_id then q.by_user else q.user_id end end $$;
create function private.ns_req_json(q public.ns_requests) returns jsonb language sql stable set search_path = '' as $$
  select to_jsonb(q) - array['log', 'alt_by'] || jsonb_build_object('turn', private.ns_turn(q) = auth.uid(), 'side', case auth.uid() when q.user_id then 'to' when q.by_user then 'by' end,
    'alt_from', case q.alt_by when q.user_id then q.name when q.by_user then q.by_name end) $$;
create function private.ns_time_check(p_term text, p_day date, p_s time, p_e time) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_day is null or p_s is null or p_e is null or p_e <= p_s then raise exception 'ใส่วันที่และเวลาให้ครบ (เวลาสิ้นสุดต้องหลังเวลาเริ่ม)' using errcode = '22023'; end if;
  if (p_day + p_s) at time zone 'Asia/Bangkok' <= now() then raise exception 'วันเวลานัดต้องยังไม่ผ่านไป' using errcode = '22023'; end if;
  if exists (select 1 from public.ns_rounds r where r.term = p_term and p_day not between coalesce(r.starts, '-infinity') and coalesce(r.ends, 'infinity')) or p_day > current_date + 200 then
    raise exception 'วันนัดต้องอยู่ในช่วงเวลาของรอบการนิเทศ' using errcode = '22023'; end if;
end $$;

-- the people I may ask, and every request I may see (mine; a head own group; executives and the menu's admins all)
create function public.ns_plan(p_term text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); v_all boolean; v_heads text[]; v_dept text;
begin
  if me is null or not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  v_all := private.ns_see_all(); v_heads := private.ns_my_depts(); select dept into v_dept from public.ss_people where user_id = me;
  return jsonb_build_object(
    'sup', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'level', x.level) order by x.level = 'peer', x.level = 'head', x.name), '[]') from (
        select p.id, p.name, private.ns_level(p.id, me) as level from public.profiles p
        where p.id <> me and p.staff_status = 'active' and (p.role = 'executive' or p.id in (select s.user_id from public.ss_people s where s.dept = v_dept) or p.id in (select h.user_id from public.ss_heads h where h.dept = v_dept))) x where x.level is not null),
    'items', (select coalesce(jsonb_agg(private.ns_req_json(q) order by q.day, q.starts), '[]') from public.ns_requests q
        where q.term = p_term and (me in (q.user_id, q.by_user) or v_all or q.dept = any (v_heads))));
end $$;

-- what else both people have at that time. A warning only: they may still agree on it
create function public.ns_clash(p_other uuid, p_day date, p_starts time, p_ends time, p_skip uuid default null, p_i_supervise boolean default false) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); v_sup uuid := case when p_i_supervise then me else p_other end;
begin
  if me is null or not coalesce(private.is_staff(), false) or not (private.ns_level(me, p_other) is not null or private.ns_level(p_other, me) is not null) then raise exception 'ดูได้เฉพาะคู่ที่นิเทศกันได้' using errcode = '42501'; end if;
  if p_day is null or p_starts is null or p_ends is null or p_ends <= p_starts then return '[]'; end if;
  return (select coalesce(jsonb_agg(distinct x.t), '[]') from (
    select private.acad_name(q.w) || ' มีนัดนิเทศอื่น ' || to_char(q.starts, 'HH24:MI') || '–' || to_char(q.ends, 'HH24:MI') || ' น.' as t
      from (select u.w, r.starts, r.ends from public.ns_requests r cross join lateral (values (r.user_id), (r.by_user)) u (w)
             where r.status = 'accepted' and r.day = p_day and r.id is distinct from p_skip and r.starts < p_ends and r.ends > p_starts and u.w in (me, p_other)) q
    union all
    select private.acad_name(v_sup) || ' มีสอน คาบ ' || s.period || ' (' || coalesce(s.subject, '') || ' ม.' || s.grade || '/' || s.room || ')'
      from public.tt_teachers t join public.tt_slots s on s.year = t.year and s.term = t.term and s.teacher = t.name and s.kind = 'class' and s.day = extract(isodow from p_day)::int
      join public.tt_periods e on e.year = s.year and e.term = s.term and e.period = s.period
      where t.confirmed and t.user_id = v_sup and (t.year, t.term) = (select y.year, y.term from public.tt_periods y order by y.year desc, y.term desc limit 1) and e.starts < p_ends and e.ends > p_starts
    union all
    select private.acad_name(b.sub_user) || ' มีสอนแทน คาบ ' || b.period from public.ss_subs b
      join public.tt_periods e on (e.year, e.term) = (select y.year, y.term from public.tt_periods y order by y.year desc, y.term desc limit 1) and e.period = b.period
      where b.status = 'assigned' and b.day = p_day and b.sub_user in (me, p_other) and e.starts < p_ends and e.ends > p_starts
    union all
    select private.acad_name(l.user_id) || ' ไม่อยู่ในวันนั้น (ตามระบบจัดสอนแทน)' from public.ss_leaves l where l.status = 'active' and l.user_id in (me, p_other) and p_day between l.from_date and l.to_date) x);
end $$;

create function public.ns_request_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); v_by uuid := private.as_uuid(p->>'by'); v_level text; q public.ns_requests;
begin
  if me is null or not coalesce(private.is_staff(), false) then raise exception 'เฉพาะครู / บุคลากร' using errcode = '42501'; end if;
  if not private.ns_on(p->>'term') then raise exception 'รอบการนิเทศนี้ยังไม่เปิด หรือปิดแล้ว' using errcode = '22023'; end if;
  if v_by = me then raise exception 'ขอนิเทศตนเองไม่ได้' using errcode = '42501'; end if;
  v_level := private.ns_level(v_by, me);
  if v_level is null then raise exception 'เลือกผู้นิเทศจากรายชื่อ (ผู้บริหาร หัวหน้ากลุ่ม หรือเพื่อนครูในกลุ่มสาระของคุณ)' using errcode = '42501'; end if;
  if btrim(coalesce(p->>'course', '')) = '' or coalesce(p->>'grade', '') !~ '^[1-6]$' or coalesce(p->>'room', '') !~ '^[1-9][0-9]?$' then raise exception 'ใส่รายวิชา ชั้น และห้อง' using errcode = '22023'; end if;
  perform private.ns_time_check(p->>'term', nullif(p->>'day', '')::date, nullif(p->>'starts', '')::time, nullif(p->>'ends', '')::time);
  begin
    insert into public.ns_requests (term, user_id, name, dept, by_user, by_name, level, code, course, grade, room, place, day, starts, ends, note)
    select p->>'term', me, private.acad_name(me), s.dept, v_by, private.acad_name(v_by), v_level, left(btrim(coalesce(p->>'code', '')), 20), left(btrim(p->>'course'), 150), (p->>'grade')::int, (p->>'room')::int,
      nullif(left(btrim(coalesce(p->>'place', '')), 100), ''), (p->>'day')::date, (p->>'starts')::time, (p->>'ends')::time, nullif(left(btrim(coalesce(p->>'note', '')), 300), '')
    from public.ss_people s where s.user_id = me returning * into q;
  exception when unique_violation then raise exception 'คุณมีคำขอหรือนัดกับผู้นิเทศคนนี้อยู่แล้ว' using errcode = '22023'; end;
  perform private.acad_log('ns', 'ขอรับการนิเทศ', q.term || ' · ผู้นิเทศ ' || q.by_name || ' · ' || private.ns_when(q.day, q.starts, q.ends), q.id::text);
  perform private.push_notify(array[q.by_user], 'นิเทศการจัดการเรียนรู้: มีคำขอรับการนิเทศ', q.name || ' · ' || private.ns_when(q.day, q.starts, q.ends), '#/ns?tab=plan', 'ns-req-' || left(q.id::text, 8));
  return private.ns_req_json(q);
end $$;

create function public.ns_request_act(p_id uuid, p_action text, p_seen timestamptz, p jsonb default '{}') returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); q public.ns_requests; v_note text := nullif(left(btrim(coalesce(p->>'note', '')), 300), ''); d date; s time; e time; v_other uuid; v_title text; v_text text;
begin
  select * into q from public.ns_requests where id = p_id for update;
  if not found or not coalesce(private.is_staff(), false) or me not in (q.user_id, q.by_user) then raise exception 'ไม่พบคำขอนี้' using errcode = 'P0002'; end if;
  if q.updated_at is distinct from p_seen then raise exception 'คำขอนี้เพิ่งเปลี่ยน โหลดหน้าใหม่ก่อน' using errcode = 'PT409'; end if;
  if q.status not in ('waiting', 'proposed', 'accepted') then raise exception 'คำขอนี้จบแล้ว' using errcode = '22023'; end if;
  v_other := case me when q.user_id then q.by_user else q.user_id end;
  if p_action in ('accept', 'propose') and not private.ns_on(q.term) then raise exception 'รอบการนิเทศนี้ปิดแล้ว' using errcode = '22023'; end if;
  if p_action = 'accept' then
    if private.ns_turn(q) is distinct from me then raise exception 'ยังไม่ถึงคิวคุณตอบคำขอนี้' using errcode = '42501'; end if;
    d := coalesce((q.alt->>'day')::date, q.day); s := coalesce((q.alt->>'starts')::time, q.starts); e := coalesce((q.alt->>'ends')::time, q.ends);
    perform private.ns_time_check(q.term, d, s, e);
    update public.ns_requests set status = 'accepted', day = d, starts = s, ends = e, place = coalesce(q.alt->>'place', q.place), alt = null, alt_by = null, reason = null where id = p_id;
    v_title := 'ตอบรับนัดนิเทศแล้ว'; v_text := private.ns_when(d, s, e);
  elsif p_action = 'propose' then   -- the answer to a request, an answer to a proposal, or moving an agreed appointment
    if q.status <> 'accepted' and private.ns_turn(q) is distinct from me then raise exception 'ยังไม่ถึงคิวคุณตอบคำขอนี้' using errcode = '42501'; end if;
    d := nullif(p->>'day', '')::date; s := nullif(p->>'starts', '')::time; e := nullif(p->>'ends', '')::time;
    perform private.ns_time_check(q.term, d, s, e);
    update public.ns_requests set status = 'proposed', alt_by = me, reason = null,
      alt = jsonb_strip_nulls(jsonb_build_object('day', d, 'starts', s, 'ends', e, 'place', nullif(left(btrim(coalesce(p->>'place', '')), 100), ''), 'note', v_note)) where id = p_id;
    v_title := case q.status when 'accepted' then 'ขอเลื่อนนัดนิเทศ' else 'เสนอเวลานิเทศใหม่' end; v_text := private.ns_when(d, s, e) || ' · รอคุณยืนยัน';
  elsif p_action = 'reject' then
    if me <> q.by_user or private.ns_turn(q) is distinct from me then raise exception 'เฉพาะผู้นิเทศที่ถูกขอ' using errcode = '42501'; end if;
    if length(coalesce(v_note, '')) < 3 then raise exception 'ใส่เหตุผลที่ปฏิเสธ' using errcode = '22023'; end if;
    update public.ns_requests set status = 'rejected', reason = v_note, alt = null, alt_by = null where id = p_id;
    v_title := 'คำขอรับการนิเทศถูกปฏิเสธ'; v_text := v_note;
  elsif p_action = 'cancel' then
    if q.status = 'waiting' and me = q.by_user then raise exception 'คำขอที่ยังไม่ตอบ ให้กดปฏิเสธพร้อมเหตุผล' using errcode = '22023'; end if;
    if q.status = 'accepted' and length(coalesce(v_note, '')) < 3 then raise exception 'ใส่เหตุผลที่ยกเลิกนัด' using errcode = '22023'; end if;
    update public.ns_requests set status = 'cancelled', reason = v_note, alt = null, alt_by = null where id = p_id;
    v_title := case q.status when 'accepted' then 'ยกเลิกนัดนิเทศ' else 'ยกเลิกคำขอรับการนิเทศ' end; v_text := private.ns_when(q.day, q.starts, q.ends) || coalesce(' · ' || v_note, '');
  else raise exception 'ไม่รู้จักคำสั่งนี้' using errcode = '22023'; end if;
  update public.ns_requests set updated_at = clock_timestamp(), log = log || jsonb_build_object('at', now(), 'by', private.acad_name(me), 'a', p_action, 'note', v_text) where id = p_id returning * into q;
  perform private.acad_log('ns', v_title, q.term || ' · ' || q.name || ' · ผู้นิเทศ ' || q.by_name || ' · ' || v_text, q.id::text);
  perform private.push_notify(array[v_other], 'นิเทศการจัดการเรียนรู้: ' || v_title, private.acad_name(me) || ' · ' || left(v_text, 200), '#/ns?tab=plan', 'ns-req-' || left(q.id::text, 8));
  return private.ns_req_json(q);
end $$;

-- both people are told 1 day and 1 hour before (same rule as the calendar); a moved appointment is told again
create function private.ns_remind(p_now timestamptz default now()) returns int language plpgsql security definer set search_path = '' as $$
declare r record; v_n int := 0;
begin
  for r in select x.*, w.what from (select q.*, (q.day + q.starts) at time zone 'Asia/Bangkok' as t0 from public.ns_requests q
      where q.status = 'accepted' and q.day between (p_now at time zone 'Asia/Bangkok')::date and (p_now at time zone 'Asia/Bangkok')::date + 2) x
    cross join lateral (values ('day', x.t0 - interval '1 day', x.t0 - interval '23 hours'), ('hour', x.t0 - interval '1 hour', x.t0)) w (what, from_at, to_at)
    where p_now >= w.from_at and p_now < w.to_at
  loop
    insert into private.ns_reminded (request_id, what, starts) values (r.id, r.what, r.t0) on conflict do nothing;
    continue when not found;
    perform private.push_notify(array[u.w], 'นัดนิเทศ' || case r.what when 'day' then 'พรุ่งนี้' else 'อีก 1 ชั่วโมง' end,
      private.ns_when(r.day, r.starts, r.ends) || ' · ม.' || r.grade || '/' || r.room || coalesce(' · ' || r.place, '') || ' · ' || u.t, '#/ns?tab=plan', 'ns-rem-' || left(r.id::text, 8))
      from (values (r.user_id, 'ผู้นิเทศ ' || r.by_name), (r.by_user, 'ผู้รับการนิเทศ ' || r.name)) u (w, t);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
select cron.schedule('ns-remind', '*/5 * * * *', 'select private.ns_remind()');

revoke all on function private.ns_when(date, time, time), private.ns_turn(public.ns_requests), private.ns_req_json(public.ns_requests), private.ns_time_check(text, date, time, time), private.ns_remind(timestamptz) from public, anon, authenticated;
revoke all on function public.ns_plan(text), public.ns_clash(uuid, date, time, time, uuid, boolean), public.ns_request_save(jsonb), public.ns_request_act(uuid, text, timestamptz, jsonb) from public, anon;
grant execute on function public.ns_plan(text), public.ns_clash(uuid, date, time, time, uuid, boolean), public.ns_request_save(jsonb), public.ns_request_act(uuid, text, timestamptz, jsonb) to authenticated;

do $m$ declare s text; r record; begin
  for r in select * from (values
    ('private.readonly_guard()', '''ns_visits'')', '''ns_visits'', ''ns_requests'')'),
    -- a confirmed form ends the open request of the same two people (at most one per term)
    ('public.ns_visit_save(jsonb)', '    perform private.acad_log(''ns'', ''ยืนยันผลการนิเทศ''', $x$    update public.ns_requests q set status = 'done', visit_id = v.id, alt = null, alt_by = null, updated_at = clock_timestamp(), log = q.log || jsonb_build_object('at', now(), 'by', v.by_name, 'a', 'done')
      where q.term = v.term and q.user_id = v.user_id and q.by_user = v.by_user and q.status in ('waiting', 'proposed', 'accepted');
    perform private.acad_log('ns', 'ยืนยันผลการนิเทศ'$x$),
    ('public.acad_todo()', 'jsonb_build_object(''ev'', public.ev_todo(),', $x$jsonb_build_object('ev', public.ev_todo(),
    'ns', (select count(*) from public.ns_requests q where auth.uid() in (q.user_id, q.by_user) and q.status in ('waiting', 'proposed') and private.ns_turn(q) = auth.uid()),$x$)) t (f, a, b) loop
    s := pg_get_functiondef(r.f::regprocedure);
    if (length(s) - length(replace(s, r.a, ''))) / length(r.a) <> 1 then raise exception 'patch %', r.f; end if;
    execute replace(s, r.a, r.b);
  end loop;
end $m$;
