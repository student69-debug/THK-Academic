-- แผนการสอน: remind teachers who have not sent their plan, 7 / 3 / 1 days before the due date and on the due day, 08:00 Bangkok.
-- Once per day (private.lp_reminded). Admin switch lp_settings.remind (default on). Targets = ss_people dept holders (the overview list)
-- whose plan of the year is not sent / passed.
alter table public.lp_settings add column remind boolean not null default true;

create table private.lp_reminded (day date primary key, people int not null default 0, at timestamptz not null default now());
alter table private.lp_reminded enable row level security;
revoke all on private.lp_reminded from public, anon, authenticated;

create or replace function private.lp_remind_due() returns int
language plpgsql security definer set search_path = '' as $$
declare s public.lp_settings; v_today date := (now() at time zone 'Asia/Bangkok')::date; v_left int; v_to uuid[];
begin
  select * into s from public.lp_settings where id = 1;
  if s.due is null or not s.remind then return 0; end if;
  v_left := s.due - v_today;
  if v_left not in (7, 3, 1, 0) then return 0; end if;
  if exists (select 1 from private.lp_reminded where day = v_today) then return 0; end if;
  v_to := array(select sp.user_id from public.ss_people sp join public.profiles pr on pr.id = sp.user_id
                 where sp.dept is not null and pr.role not in ('pending', 'parent', 'security', 'executive')
                   and not exists (select 1 from public.lp_plans pl where pl.user_id = sp.user_id and pl.year = s.year and pl.status in ('sent', 'passed')));
  insert into private.lp_reminded (day, people) values (v_today, coalesce(array_length(v_to, 1), 0));
  delete from private.lp_reminded where day < v_today - 400;
  if coalesce(array_length(v_to, 1), 0) > 0 then
    perform private.push_notify(v_to, 'แผนการสอน: ' || case when v_left = 0 then 'วันนี้ครบกำหนดส่ง' else 'อีก ' || v_left || ' วันครบกำหนดส่ง' end,
      'ปีการศึกษา ' || s.year || ' · กำหนดส่ง ' || to_char(s.due, 'DD/MM/') || (extract(year from s.due)::int + 543) || ' · คุณยังไม่ได้ส่งแผน', '#/lp', 'lp-remind');
  end if;
  return coalesce(array_length(v_to, 1), 0);
end $$;
revoke all on function private.lp_remind_due() from public, anon, authenticated;

create or replace function public.lp_settings_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_year int; v_due date;
begin
  if auth.uid() is null or not private.acad_admin() then raise exception 'เฉพาะผู้ดูแล THK-Academic' using errcode = '42501'; end if;
  begin v_year := (p->>'year')::int; v_due := nullif(p->>'due', '')::date;
  exception when others then raise exception 'ข้อมูลไม่ถูกต้อง' using errcode = '22023'; end;
  if v_year is null or v_year not between 2560 and 2700 then raise exception 'ปีการศึกษาไม่ถูกต้อง (พ.ศ.)' using errcode = '22023'; end if;
  update public.lp_settings set year = v_year, due = v_due, remind = coalesce((p->>'remind')::boolean, remind),
    by_name = (select coalesce(name, email) from public.profiles where id = auth.uid()), updated_at = now() where id = 1;
  return jsonb_build_object('ok', true);
end $$;

select cron.schedule('lp-remind', '0 1 * * *', 'select private.lp_remind_due()');
