-- calendar: every staff member is told 1 day and 1 hour before an event starts (no time given = 08:00). Once per event, moment and start: an event moved to another time is told again
create table private.acad_event_reminded (
  event_id uuid not null references public.acad_events (id) on delete cascade,
  what text not null check (what in ('day', 'hour')),
  starts timestamptz not null,
  at timestamptz not null default now(),
  primary key (event_id, what, starts)
);
alter table private.acad_event_reminded enable row level security;
revoke all on private.acad_event_reminded from public, anon, authenticated;

create function private.acad_event_remind(p_now timestamptz default now()) returns int language plpgsql security definer set search_path = '' as $$
declare e record; v_to uuid[]; v_n int := 0;
begin
  for e in
    select x.id, x.title, x.place, x.start_date, x.start_time, x.starts, w.what
    from (select ev.*, (ev.start_date + coalesce(ev.start_time, time '08:00')) at time zone 'Asia/Bangkok' as starts from public.acad_events ev
           where ev.start_date between (p_now at time zone 'Asia/Bangkok')::date and (p_now at time zone 'Asia/Bangkok')::date + 2) x
    cross join lateral (values ('day', x.starts - interval '1 day', x.starts - interval '23 hours'), ('hour', x.starts - interval '1 hour', x.starts)) w (what, from_at, to_at)
    where p_now >= w.from_at and p_now < w.to_at   -- an event added too late for one moment is not told about it afterwards
    order by x.starts
  loop
    insert into private.acad_event_reminded (event_id, what, starts) values (e.id, e.what, e.starts) on conflict do nothing;
    continue when not found;
    v_to := coalesce(v_to, array(select id from public.profiles where role not in ('pending', 'intern', 'parent', 'security')));
    perform private.push_notify(v_to,
      'ปฏิทิน: ' || case e.what when 'day' then 'พรุ่งนี้ ' else 'อีก 1 ชั่วโมง ' end || left(e.title, 80),
      to_char(e.start_date, 'DD/MM/') || (extract(year from e.start_date)::int + 543) || case when e.start_time is null then '' else ' · ' || to_char(e.start_time, 'HH24:MI') || ' น.' end || coalesce(' · ' || left(e.place, 80), ''),
      '#/cal?m=' || to_char(e.start_date, 'YYYY-MM'), 'cal-' || left(e.id::text, 8));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function private.acad_event_remind(timestamptz) from public, anon, authenticated;

select cron.schedule('acad-event-remind', '*/5 * * * *', 'select private.acad_event_remind()');

insert into public.help_faq (question, answer, keywords) values ('ปฏิทินวิชาการ แจ้งเตือนกิจกรรมก่อน 1 วัน และก่อน 1 ชั่วโมง', 'TK-Academic → ปฏิทิน: ทุกกิจกรรมแจ้งเตือนครูและบุคลากรทุกคนให้เอง 2 ครั้ง คือก่อนเริ่ม 1 วัน และก่อนเริ่ม 1 ชั่วโมง ขึ้นที่กระดิ่ง และเด้งบนเครื่องที่เปิดรับการแจ้งเตือนของ TK-Academic · กิจกรรมหลายวันนับจากวันแรก · ไม่ได้ใส่เวลาเริ่ม นับจาก 08:00 น. · แก้วันหรือเวลา ระบบแจ้งตามเวลาใหม่ · ลบกิจกรรมแล้วไม่แจ้ง', array['ปฏิทิน', 'แจ้งเตือนกิจกรรม', 'ก่อน 1 วัน', 'ก่อน 1 ชั่วโมง']);
