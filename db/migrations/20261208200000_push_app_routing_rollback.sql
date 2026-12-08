-- Rollback of push_app_routing: every notification to every device again (THK-Academic devices are dropped).
delete from public.push_subs where app = 'academic';
create or replace function private.push_notify(p_users uuid[], p_title text, p_body text, p_url text, p_tag text)
returns integer language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into public.notices (user_id, title, body, url, tag)
  select p.id, left(p_title, 120), left(coalesce(p_body, ''), 400), coalesce(p_url, '#/'), coalesce(p_tag, '')
    from public.profiles p where p.id = any (p_users);
  insert into private.push_queue (user_id, title, body, url, tag)
  select distinct s.user_id, p_title, p_body, p_url, p_tag from public.push_subs s where s.user_id = any (p_users);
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
    from private.push_queue q join public.push_subs s on s.user_id = q.user_id where q.id = any (ids);
end $$;
-- push_subscribe / push_test keep working with their extra defaulted argument; the columns may stay.
