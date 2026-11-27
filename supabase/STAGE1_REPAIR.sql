-- DV Navigator Stage 1: additive database permission/schema repair.
-- Review with STAGE1_PREFLIGHT.sql first. Safe to re-run.
-- This migration does not modify user rows, subscriptions, orders, or payment history.

begin;

do $$
begin
  -- The server uses the secret service_role client only for optional profile
  -- enrichment and server-side operations. Authenticated users do not receive
  -- this privilege.
  if to_regclass('public.user_profiles') is not null then
    execute 'grant select on table public.user_profiles to service_role';
  end if;

  -- Keep server-only monitoring tables accessible to the server client if the
  -- base DV_SOURCE_MONITOR.sql migration has already created them.
  if to_regclass('public.dv_source_monitor_sources') is not null then
    execute 'grant select, insert, update, delete on table public.dv_source_monitor_sources to service_role';
  end if;
  if to_regclass('public.dv_source_monitor_runs') is not null then
    execute 'grant select, insert, update, delete on table public.dv_source_monitor_runs to service_role';
    execute 'alter table public.dv_source_monitor_runs add column if not exists blocked_count integer not null default 0';
  end if;
  if to_regclass('public.dv_source_monitor_events') is not null then
    execute 'grant select, insert, update, delete on table public.dv_source_monitor_events to service_role';
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
