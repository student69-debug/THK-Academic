-- rollback of 20261219030000_ss_exchange_rules.sql: restores the saved functions, drops what was added
drop function if exists public.ss_auto(uuid, date, uuid, uuid[]);
drop function if exists private.ss_rank2(uuid) cascade;
drop function if exists private.ss_swap_options(uuid) cascade;
do $rb$ declare r record; begin
  for r in select def from private.ss_fn_bak_20261219 order by (sig like '%ss_rank2%' or sig like '%ss_swap_options%') desc loop execute r.def; end loop;
end $rb$;
drop function if exists public.ss_place_save(jsonb);
drop function if exists private.ss_place_err(text, date, int, int, int, uuid[]);
drop function if exists private.ss_gate(uuid, text, uuid, boolean);
drop function if exists private.ss_admins_except(uuid);
drop function if exists private.ss_exc_label(text);
drop table if exists private.ss_exceptions;
drop table if exists public.ss_places;
alter table public.ss_subs drop column if exists exception;
-- data copies stay in private.ss_bak_20261219_* (leaves / subs / signs) until removed by hand
