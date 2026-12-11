-- THK-Academic bell: read marks + clear kept per person (every device), only this site's notices (tags sv-% / sub-%)
create table if not exists private.acad_bell (
  user_id uuid primary key references auth.users(id) on delete cascade,
  marks jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table private.acad_bell enable row level security;
revoke all on private.acad_bell from public, anon, authenticated;

create or replace function public.acad_bell_marks()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select marks from private.acad_bell where user_id = auth.uid()), '{}'::jsonb)
  where coalesce(private.is_staff(), false);
$$;

create or replace function public.acad_bell_mark(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) then raise exception 'เฉพาะบุคลากร' using errcode = '42501'; end if;
  if jsonb_typeof(p) <> 'object' or length(p::text) > 8000 then raise exception 'ข้อมูลไม่ถูกต้อง' using errcode = '22023'; end if;
  insert into private.acad_bell (user_id, marks, updated_at) values (auth.uid(), p, now())
  on conflict (user_id) do update set marks = excluded.marks, updated_at = now();
end $$;

create or replace function public.acad_bell_clear(p_before timestamptz)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if auth.uid() is null or not coalesce(private.is_staff(), false) then raise exception 'เฉพาะบุคลากร' using errcode = '42501'; end if;
  delete from public.notices where user_id = auth.uid() and (tag like 'sv-%' or tag like 'sub-%') and at <= coalesce(p_before, now());
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke all on function public.acad_bell_marks(), public.acad_bell_mark(jsonb), public.acad_bell_clear(timestamptz) from public, anon;
grant execute on function public.acad_bell_marks(), public.acad_bell_mark(jsonb), public.acad_bell_clear(timestamptz) to authenticated;
