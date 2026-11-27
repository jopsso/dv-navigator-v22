-- DV Navigator: deactivate sources that return HTTP 403 from Vercel.
-- Run once in Supabase SQL Editor after deploying the matching application code.
-- Rows and historical events are intentionally preserved; only automated polling is disabled.

update public.dv_source_monitor_sources
set is_active = false,
    last_http_status = null,
    last_error = null,
    updated_at = now()
where source_key in (
  'dv-program',
  'dv-instructions',
  'visa-bulletin',
  'edv-status-check',
  'travel-visa-newsroom',
  'dv-issuance-guidance'
)
and is_active is distinct from false;
