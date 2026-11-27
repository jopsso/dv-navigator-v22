-- Read-only Stage 1 schema and privilege audit.
-- Run before STAGE1_REPAIR.sql. This reports what exists; it does not change data.

with required_tables(table_name) as (
  values
    ('admin_users'),
    ('user_profiles'),
    ('telegram_accounts'),
    ('dv_products'),
    ('dv_payment_orders'),
    ('dv_user_entitlements'),
    ('dv_admin_subscription_actions'),
    ('dv_source_monitor_sources'),
    ('dv_source_monitor_runs'),
    ('dv_source_monitor_events'),
    ('news_articles')
)
select
  required_tables.table_name,
  (tables.table_name is not null) as exists_in_public_schema
from required_tables
left join information_schema.tables tables
  on tables.table_schema = 'public'
 and tables.table_name = required_tables.table_name
order by required_tables.table_name;

select
  table_name,
  column_name,
  data_type,
  is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name in (
    'admin_users',
    'user_profiles',
    'telegram_accounts',
    'dv_user_entitlements',
    'dv_source_monitor_sources',
    'dv_source_monitor_runs',
    'dv_source_monitor_events'
  )
order by table_name, ordinal_position;

select
  routine_name,
  routine_type
from information_schema.routines
where specific_schema = 'public'
  and routine_name in (
    'is_dv_admin',
    'dv_has_current_access',
    'record_dv_source_monitor_check',
    'admin_adjust_dv_entitlement',
    'refund_dv_stars_order'
  )
order by routine_name;

select
  table_name,
  privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and grantee = 'service_role'
  and table_name in (
    'user_profiles',
    'dv_source_monitor_sources',
    'dv_source_monitor_runs',
    'dv_source_monitor_events'
  )
order by table_name, privilege_type;
