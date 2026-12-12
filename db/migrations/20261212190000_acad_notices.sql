-- THK-Academic notifications stay in THK-Academic (owner, 12 Dec 2026: a THK-Academic test notice showed in Student Life's bell;
-- "เว็บคนพัฒนาคนละคน จะต้องไม่ไปยุ่งเกี่ยวกับเว็บของคนนั้นๆ").
-- push_notify used to write every notice into public.notices (Student Life's bell inbox) and, for people without a THK-Academic device,
-- pushed THK-Academic notices to their Student Life app. Now: urls #/sv #/tt #/sub #/lp #/admins #/academic go to public.acad_notices
-- and only to THK-Academic devices; everything else is unchanged (public.notices + Student Life devices).

create table public.acad_notices (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  body text not null default '',
  url text not null default '#/academic',
  tag text not null default '',
  at timestamptz not null default now(),
  read_at timestamptz
);
create index acad_notices_user_at on public.acad_notices (user_id, at desc);
alter table public.acad_notices enable row level security;
create policy "own acad notices" on public.acad_notices for select to authenticated using (user_id = (select auth.uid()));
create policy "staff only: acad notices" on public.acad_notices as restrictive for select to authenticated using ((select coalesce(private.is_staff(), false)));
revoke all on public.acad_notices from anon, authenticated;
grant select on public.acad_notices to authenticated;
create trigger zz_readonly_guard before insert or update or delete on public.acad_notices for each statement execute function private.readonly_guard();

-- executives (e.g. a supervision leader) may cause a notice, like 'notices'
do $$ declare d text := pg_get_functiondef('private.readonly_guard'::regproc); n text;
begin
  n := replace(d, '''notices'', ''usage_hourly''', '''notices'', ''acad_notices'', ''usage_hourly''');
  if n = d then raise exception 'readonly_guard patch did not apply'; end if;
  execute n;
end $$;

create or replace function private.push_notify(p_users uuid[], p_title text, p_body text, p_url text, p_tag text)
 returns integer language plpgsql security definer set search_path to ''
as $function$
declare n int; v_acad boolean := coalesce(p_url, '') ~ '^#/(sv|tt|sub|lp|admins|academic)([/?]|$)';
begin
  if v_acad then
    insert into public.acad_notices (user_id, title, body, url, tag)
    select p.id, left(p_title, 120), left(coalesce(p_body, ''), 400), coalesce(p_url, '#/academic'), coalesce(p_tag, '')
      from public.profiles p where p.id = any (p_users);
  else
    insert into public.notices (user_id, title, body, url, tag)
    select p.id, left(p_title, 120), left(coalesce(p_body, ''), 400), coalesce(p_url, '#/'), coalesce(p_tag, '')
      from public.profiles p where p.id = any (p_users);
  end if;
  insert into private.push_queue (user_id, title, body, url, tag, app)
  select distinct s.user_id, p_title, p_body, p_url, p_tag, case when v_acad then 'academic' else 'life' end
    from public.push_subs s
   where s.user_id = any (p_users) and s.app = case when v_acad then 'academic' else 'life' end;
  get diagnostics n = row_count;
  if n > 0 then perform private.push_kick(); end if;
  return n;
end $function$;
revoke all on function private.push_notify(uuid[], text, text, text, text) from public, anon, authenticated;

create or replace function public.acad_bell_clear(p_before timestamptz)
 returns integer language plpgsql security definer set search_path to ''
as $function$
declare v_n integer;
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) then raise exception 'เฉพาะบุคลากร' using errcode = '42501'; end if;
  delete from public.acad_notices where user_id = auth.uid() and at <= coalesce(p_before, now());
  get diagnostics v_n = row_count;
  return v_n;
end $function$;
revoke all on function public.acad_bell_clear(timestamptz) from public, anon;
grant execute on function public.acad_bell_clear(timestamptz) to authenticated;

-- move THK-Academic notices already in Student Life's inbox
with moved as (
  delete from public.notices where url ~ '^#/(sv|tt|sub|lp|admins|academic)([/?]|$)'
  returning user_id, title, body, url, tag, at, read_at)
insert into public.acad_notices (user_id, title, body, url, tag, at, read_at) select * from moved;

select cron.schedule('purge-acad-notices', '55 19 * * *', $$delete from public.acad_notices where at < now() - interval '30 days'$$);
