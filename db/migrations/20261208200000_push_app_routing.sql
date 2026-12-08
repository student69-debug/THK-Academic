-- THK-Academic as an installable app with its own Web Push (owner, 8 Dec 2026: "ทำ THK-Academic เป็น PWA แจ้งเตือนผ่าน Web Push"; approved "อนุมัติ ทำเลย").
-- Both sites share push_subs / push_queue / push-send. Each device now says which app it belongs to, and a notification
-- goes to ONE app per person: THK-Academic pages (#/sv…, #/tt, #/admins, #/academic) to the person's THK-Academic devices when
-- they have any, else to their Student Life devices (Student Life forwards #/sv/… to THK-Academic); everything else to
-- Student Life devices only. No duplicates, no notification whose page the app does not have.
-- Rollback: 20261208200000_push_app_routing_rollback.sql

alter table public.push_subs add column if not exists app text not null default 'life';
alter table public.push_subs drop constraint if exists push_subs_app_check;
alter table public.push_subs add constraint push_subs_app_check check (app in ('life', 'academic'));
alter table private.push_queue add column if not exists app text not null default 'life';

create or replace function private.push_notify(p_users uuid[], p_title text, p_body text, p_url text, p_tag text)
returns integer language plpgsql security definer set search_path = '' as $$
declare n int; v_acad boolean := coalesce(p_url, '') ~ '^#/(sv|tt|admins|academic)([/?]|$)';
begin
  insert into public.notices (user_id, title, body, url, tag)
  select p.id, left(p_title, 120), left(coalesce(p_body, ''), 400), coalesce(p_url, '#/'), coalesce(p_tag, '')
    from public.profiles p where p.id = any (p_users);
  insert into private.push_queue (user_id, title, body, url, tag, app)
  select u.uid, p_title, p_body, p_url, p_tag, a.app
    from (select distinct s.user_id uid from public.push_subs s where s.user_id = any (p_users)) u
    cross join lateral (select case when v_acad and exists (select 1 from public.push_subs x where x.user_id = u.uid and x.app = 'academic')
                                    then 'academic' else 'life' end app) a
   where exists (select 1 from public.push_subs y where y.user_id = u.uid and y.app = a.app);
  get diagnostics n = row_count;
  if n > 0 then perform private.push_kick(); end if;
  return n;
end $$;

create or replace function public.push_take()
returns table(endpoint text, p256dh text, auth text, title text, body text, url text, tag text)
language plpgsql security definer set search_path = '' as $$
declare ids bigint[];
begin
  select array_agg(q.id) into ids from (select q.id from private.push_queue q where q.sent_at is null and q.at > now() - interval '1 hour' order by q.id limit 500 for update skip locked) q;
  update private.push_queue set sent_at = now() where id = any (ids);
  return query select s.endpoint, s.p256dh, s.auth, q.title, q.body, q.url, q.tag
    from private.push_queue q join public.push_subs s on s.user_id = q.user_id and s.app = q.app where q.id = any (ids);
end $$;

drop function if exists public.push_subscribe(text, text, text, text);
create function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_ua text default null, p_app text default 'life')
returns text language plpgsql security definer set search_path = '' as $$
declare r text := private.my_role();
begin
  if auth.uid() is null or r is null or r = 'pending' then raise exception 'ยังใช้การแจ้งเตือนไม่ได้' using errcode = '42501'; end if;
  if coalesce(p_app, '') not in ('life', 'academic') then raise exception 'แอปไม่ถูกต้อง' using errcode = '22023'; end if;
  -- THK-Academic is for approved staff only (its pages refuse parents / the gate TV)
  if p_app = 'academic' and not coalesce(private.is_staff(), false) then raise exception 'ยังใช้การแจ้งเตือนไม่ได้' using errcode = '42501'; end if;
  if length(p_endpoint) > 800
     or p_endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.apple\.com)/[A-Za-z0-9._~:/?=&%+-]{10,}$'
     or p_p256dh !~ '^[A-Za-z0-9_-]{60,120}=*$' or p_auth !~ '^[A-Za-z0-9_-]{16,40}=*$' then
    raise exception 'ข้อมูลอุปกรณ์ไม่ถูกต้อง' using errcode = '22023';
  end if;
  insert into public.push_subs (user_id, endpoint, p256dh, auth, ua, app) values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_ua, 200), p_app)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, ua = excluded.ua, app = excluded.app, created_at = now();
  delete from public.push_subs where id in (select id from public.push_subs where user_id = auth.uid() order by created_at desc offset 10);
  return 'ok';
end $$;
revoke all on function public.push_subscribe(text, text, text, text, text) from public, anon;
grant execute on function public.push_subscribe(text, text, text, text, text) to authenticated;

drop function if exists public.push_test();
create function public.push_test(p_app text default 'life')
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'ต้องเข้าสู่ระบบ' using errcode = '42501'; end if;
  if (select count(*) from private.push_queue q where q.user_id = auth.uid() and q.tag = 'test' and q.at > now() - interval '1 hour') >= 5 then
    raise exception 'ทดสอบได้ชั่วโมงละ 5 ครั้ง' using errcode = '22023'; end if;
  if p_app = 'academic' then
    return private.push_notify(array[auth.uid()], 'ทดสอบการแจ้งเตือน', 'การแจ้งเตือนของ THK-Academic ใช้งานได้แล้ว', '#/academic', 'test');
  end if;
  return private.push_notify(array[auth.uid()], 'ทดสอบการแจ้งเตือน', 'การแจ้งเตือนของ Student Life ใช้งานได้แล้ว', '#/', 'test');
end $$;
revoke all on function public.push_test(text) from public, anon;
grant execute on function public.push_test(text) to authenticated;
