-- THK-Academic admin without Student Life admin (owner, 8 Dec 2026: "ให้เป็น admin แค่ THK-Academic").
-- profiles.app_access.acad_admin = true (only Student Life admins can change profiles) → private.acad_admin()
-- replaces private.is_admin() in every sv_* / tt_* function and the sv_roles read policy.
create or replace function private.acad_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_staff() and (private.is_admin() or exists (
    select 1 from public.profiles p where p.id = auth.uid() and (p.app_access ->> 'acad_admin') = 'true')), false) $$;
revoke all on function private.acad_admin() from public, anon;
grant execute on function private.acad_admin() to authenticated;

do $$
declare f record; d text; n int := 0;
begin
  for f in select p.oid from pg_proc p join pg_namespace s on s.oid = p.pronamespace
           where s.nspname in ('public','private') and (p.proname like 'sv\_%' or p.proname like 'tt\_%')
             and pg_get_functiondef(p.oid) like '%private.is_admin()%' loop
    d := replace(pg_get_functiondef(f.oid), 'private.is_admin()', 'private.acad_admin()');
    execute d; n := n + 1;
  end loop;
  if n <> 8 then raise exception 'expected 8 functions, got %', n; end if;
end $$;

drop policy "own or admin read sv roles" on public.sv_roles;
create policy "own or admin read sv roles" on public.sv_roles for select to authenticated
  using (user_id = (select auth.uid()) or (select private.acad_admin()));

-- the first THK-Academic admin was ticked here once (owner's request); the account stays out of this public repo: private/academic_admin_seed.sql

select (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname in ('public','private')
          and p.prokind = 'f' and p.prosrc like '%private.acad_admin()%') uses_acad_admin,
       (select count(*) from public.profiles where app_access ->> 'acad_admin' = 'true') acad_admins;
