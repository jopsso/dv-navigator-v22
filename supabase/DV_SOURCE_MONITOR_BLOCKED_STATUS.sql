-- DV Navigator: distinguish access blocks from other monitor errors.
-- Run once in Supabase SQL Editor after deploying the matching application code.
-- 403 responses remain visible and are retried daily, but are reported separately
-- from unexpected source failures. This migration does not alter news or payments.

alter table public.dv_source_monitor_runs
  add column if not exists blocked_count integer not null default 0;

notify pgrst, 'reload schema';
