-- DV Navigator Admin Analytics
-- Safe additive migration. Run once after PREMIUM_STARS.sql and TELEGRAM_LINK.sql.
-- No existing rows, users, or entitlements are modified.

create or replace function public.get_dv_admin_analytics()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
with
user_stats as (
  select
    count(*)::bigint as total_users,
    count(*) filter (where created_at >= now() - interval '30 days')::bigint as new_users_30d
  from public.user_profiles
),
telegram_stats as (
  select count(*)::bigint as linked_telegram_users
  from public.telegram_accounts
),
order_stats as (
  select
    count(*)::bigint as total_orders,
    count(*) filter (where status = 'pending')::bigint as pending_orders,
    count(*) filter (where status = 'failed')::bigint as failed_orders,
    count(*) filter (where status = 'paid')::bigint as currently_paid_orders,
    count(*) filter (where status = 'refunded')::bigint as refunded_orders,
    count(*) filter (where status in ('paid', 'refunded'))::bigint as successful_transactions,
    count(distinct user_id) filter (where status in ('paid', 'refunded'))::bigint as unique_buyers,
    coalesce(sum(amount_stars) filter (where status in ('paid', 'refunded')), 0)::bigint as gross_paid_stars,
    coalesce(sum(amount_stars) filter (where status = 'refunded'), 0)::bigint as refunded_stars,
    coalesce(sum(amount_stars) filter (where status = 'paid'), 0)::bigint as net_stars,
    count(*) filter (where status = 'paid' and paid_at >= now() - interval '30 days')::bigint as paid_orders_30d,
    coalesce(sum(amount_stars) filter (where status = 'paid' and paid_at >= now() - interval '30 days'), 0)::bigint as net_stars_30d
  from public.dv_payment_orders
),
entitlement_stats as (
  select
    count(*) filter (where expires_at > now())::bigint as active_entitlements,
    count(*) filter (where expires_at > now() and tier = 'premium')::bigint as active_premium,
    count(*) filter (where expires_at > now() and tier = 'winner_plus')::bigint as active_winner_plus
  from public.dv_user_entitlements
),
revenue_by_product as (
  select coalesce(
    jsonb_agg(jsonb_build_object(
      'product_key', product_key,
      'tier', tier,
      'successful_orders', successful_orders,
      'net_stars', net_stars
    ) order by net_stars desc),
    '[]'::jsonb
  ) as items
  from (
    select product_key, tier,
      count(*)::bigint as successful_orders,
      coalesce(sum(amount_stars), 0)::bigint as net_stars
    from public.dv_payment_orders
    where status = 'paid'
    group by product_key, tier
  ) grouped_products
),
payment_events as (
  select paid_at::date as event_day, amount_stars::bigint as delta_stars
  from public.dv_payment_orders
  where paid_at is not null and status in ('paid', 'refunded')
  union all
  select refunded_at::date as event_day, -amount_stars::bigint as delta_stars
  from public.dv_payment_orders
  where refunded_at is not null and status = 'refunded'
),
daily_revenue as (
  select coalesce(
    jsonb_agg(jsonb_build_object('day', day_label, 'stars', stars) order by day_label),
    '[]'::jsonb
  ) as items
  from (
    select
      to_char(days.day::date, 'YYYY-MM-DD') as day_label,
      coalesce(sum(events.delta_stars), 0)::bigint as stars
    from generate_series(current_date - interval '29 days', current_date, interval '1 day') as days(day)
    left join payment_events events on events.event_day = days.day::date
    group by days.day
  ) daily
),
recent_orders as (
  select coalesce(
    jsonb_agg(jsonb_build_object(
      'id', id,
      'product_key', product_key,
      'tier', tier,
      'amount_stars', amount_stars,
      'status', status,
      'created_at', created_at,
      'paid_at', paid_at
    ) order by created_at desc),
    '[]'::jsonb
  ) as items
  from (
    select id, product_key, tier, amount_stars, status, created_at, paid_at
    from public.dv_payment_orders
    order by created_at desc
    limit 12
  ) latest
)
select jsonb_build_object(
  'generated_at', now(),
  'users', jsonb_build_object(
    'total', user_stats.total_users,
    'new_30d', user_stats.new_users_30d,
    'telegram_linked', telegram_stats.linked_telegram_users
  ),
  'payments', jsonb_build_object(
    'total_orders', order_stats.total_orders,
    'pending_orders', order_stats.pending_orders,
    'failed_orders', order_stats.failed_orders,
    'currently_paid_orders', order_stats.currently_paid_orders,
    'refunded_orders', order_stats.refunded_orders,
    'successful_transactions', order_stats.successful_transactions,
    'unique_buyers', order_stats.unique_buyers,
    'gross_paid_stars', order_stats.gross_paid_stars,
    'refunded_stars', order_stats.refunded_stars,
    'net_stars', order_stats.net_stars,
    'paid_orders_30d', order_stats.paid_orders_30d,
    'net_stars_30d', order_stats.net_stars_30d,
    'buyer_conversion_percent', case
      when user_stats.total_users = 0 then 0
      else round(100.0 * order_stats.unique_buyers / user_stats.total_users, 1)
    end
  ),
  'entitlements', jsonb_build_object(
    'active_total', entitlement_stats.active_entitlements,
    'active_premium', entitlement_stats.active_premium,
    'active_winner_plus', entitlement_stats.active_winner_plus
  ),
  'revenue_by_product', revenue_by_product.items,
  'daily_revenue', daily_revenue.items,
  'recent_orders', recent_orders.items
)
from user_stats, telegram_stats, order_stats, entitlement_stats, revenue_by_product, daily_revenue, recent_orders;
$$;

revoke all on function public.get_dv_admin_analytics() from public, anon, authenticated;
grant execute on function public.get_dv_admin_analytics() to service_role;

comment on function public.get_dv_admin_analytics() is
  'Aggregated DV Navigator admin analytics. Execute only through the server after admin_users membership check.';
