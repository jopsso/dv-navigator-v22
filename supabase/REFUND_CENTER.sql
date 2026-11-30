-- DV Navigator Refund Center & subscription administration
-- Additive migration. Run after PREMIUM_STARS.sql and ADMIN_ANALYTICS.sql.
-- Does not delete or rewrite users, orders, purchases, or existing entitlements.

create table if not exists public.dv_admin_subscription_actions (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  target_user_id uuid not null references auth.users(id) on delete cascade,
  tier text not null check (tier in ('photo_pass', 'premium', 'winner_plus')),
  action text not null check (action in ('extend', 'revoke', 'refund')),
  days_added integer not null default 0 check (days_added between 0 and 365),
  reason text not null check (length(trim(reason)) between 5 and 500),
  order_id uuid references public.dv_payment_orders(id) on delete set null,
  old_expires_at timestamptz,
  new_expires_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.dv_admin_subscription_actions drop constraint if exists dv_admin_subscription_actions_tier_check;
alter table public.dv_admin_subscription_actions
  add constraint dv_admin_subscription_actions_tier_check check (tier in ('photo_pass', 'premium', 'winner_plus'));

create index if not exists dv_admin_subscription_actions_created_idx
  on public.dv_admin_subscription_actions(created_at desc);
create index if not exists dv_admin_subscription_actions_target_idx
  on public.dv_admin_subscription_actions(target_user_id, created_at desc);

alter table public.dv_admin_subscription_actions enable row level security;
revoke all on public.dv_admin_subscription_actions from public, anon, authenticated;
grant all on public.dv_admin_subscription_actions to service_role;

create or replace function public.admin_adjust_dv_entitlement(
  p_target_user_id uuid,
  p_tier text,
  p_action text,
  p_days integer,
  p_reason text,
  p_actor_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz := now();
  v_current public.dv_user_entitlements%rowtype;
  v_found boolean := false;
  v_old_expiry timestamptz;
  v_new_expiry timestamptz;
  v_start timestamptz;
  v_days integer := coalesce(p_days, 0);
begin
  if p_actor_user_id is null or not exists (
    select 1 from public.admin_users where user_id = p_actor_user_id
  ) then
    raise exception 'Administrator verification failed';
  end if;

  if p_target_user_id is null then raise exception 'Target user is required'; end if;
  if p_tier is null or p_tier not in ('photo_pass', 'premium', 'winner_plus') then raise exception 'Invalid entitlement tier'; end if;
  if p_action not in ('extend', 'revoke') then raise exception 'Invalid entitlement action'; end if;
  if p_reason is null or length(trim(p_reason)) < 5 or length(trim(p_reason)) > 500 then
    raise exception 'A reason between 5 and 500 characters is required';
  end if;
  if p_action = 'extend' and (v_days < 1 or v_days > 365) then
    raise exception 'Extension must be between 1 and 365 days';
  end if;

  select * into v_current
  from public.dv_user_entitlements
  where user_id = p_target_user_id and tier = p_tier
  for update;
  v_found := found;
  if v_found then v_old_expiry := v_current.expires_at; end if;

  if p_action = 'revoke' then
    if not v_found then raise exception 'No entitlement exists for this user and tier'; end if;
    v_new_expiry := least(v_current.expires_at, v_now);
    update public.dv_user_entitlements
      set expires_at = v_new_expiry, updated_at = v_now
      where user_id = p_target_user_id and tier = p_tier;
  else
    if v_found and v_current.expires_at > v_now then
      v_start := v_current.starts_at;
      v_new_expiry := v_current.expires_at + make_interval(days => v_days);
    else
      v_start := v_now;
      v_new_expiry := v_now + make_interval(days => v_days);
    end if;

    insert into public.dv_user_entitlements
      (user_id, tier, starts_at, expires_at, last_order_id, updated_at)
    values
      (p_target_user_id, p_tier, v_start, v_new_expiry, null, v_now)
    on conflict (user_id, tier) do update
      set starts_at = excluded.starts_at,
          expires_at = excluded.expires_at,
          last_order_id = null,
          updated_at = excluded.updated_at;
  end if;

  insert into public.dv_admin_subscription_actions
    (actor_user_id, target_user_id, tier, action, days_added, reason, old_expires_at, new_expires_at)
  values
    (p_actor_user_id, p_target_user_id, p_tier, p_action,
     case when p_action = 'extend' then v_days else 0 end,
     trim(p_reason), v_old_expiry, v_new_expiry);

  return jsonb_build_object(
    'ok', true,
    'action', p_action,
    'target_user_id', p_target_user_id,
    'tier', p_tier,
    'old_expires_at', v_old_expiry,
    'new_expires_at', v_new_expiry
  );
end;
$$;

revoke all on function public.admin_adjust_dv_entitlement(uuid, text, text, integer, text, uuid) from public, anon, authenticated;
grant execute on function public.admin_adjust_dv_entitlement(uuid, text, text, integer, text, uuid) to service_role;

comment on table public.dv_admin_subscription_actions is
  'Auditable administrator actions on DV Navigator access. Refund transactions also recorded after Telegram confirms refund.';
comment on function public.admin_adjust_dv_entitlement(uuid, text, text, integer, text, uuid) is
  'Service-role only RPC; caller must separately verify the Supabase session and admin_users membership.';
