-- DV Navigator: three-tier monetization, access hierarchy and tier-aware AI quota.
-- Additive and data-preserving: existing orders, charges, profiles and entitlement rows remain intact.
begin;

-- Expand the existing tier constraints before introducing the Photo Pass product/access rows.
alter table public.dv_products drop constraint if exists dv_products_tier_check;
alter table public.dv_products
  add constraint dv_products_tier_check check (tier in ('photo_pass', 'premium', 'winner_plus'));

alter table public.dv_payment_orders drop constraint if exists dv_payment_orders_tier_check;
alter table public.dv_payment_orders
  add constraint dv_payment_orders_tier_check check (tier in ('photo_pass', 'premium', 'winner_plus'));

alter table public.dv_user_entitlements drop constraint if exists dv_user_entitlements_tier_check;
alter table public.dv_user_entitlements
  add constraint dv_user_entitlements_tier_check check (tier in ('photo_pass', 'premium', 'winner_plus'));

alter table public.dv_admin_subscription_actions drop constraint if exists dv_admin_subscription_actions_tier_check;
alter table public.dv_admin_subscription_actions
  add constraint dv_admin_subscription_actions_tier_check check (tier in ('photo_pass', 'premium', 'winner_plus'));

-- Keep historical catalog rows referenced by existing orders. Only replace the active offer set.
update public.dv_products
   set active = false, updated_at = now();

insert into public.dv_products
  (product_key, title, description, tier, price_stars, duration_days, features, active, sort_order)
values
  (
    'photo_pass_7d',
    '1 Готовое DV-фото',
    'Трипваер: умное кадрирование и подготовка одного готового DV-фото на 7 дней.',
    'photo_pass',
    129,
    7,
    '[
      "Умное кадрирование под 600×600 px и размер файла до 240 kB — без ретуши",
      "Повторный аудит готового JPEG",
      "Скачивание файла для одного человека"
    ]'::jsonb,
    true,
    10
  ),
  (
    'premium_30d',
    'Семейный и полный доступ',
    'Хит продаж: полный доступ к инструментам DV Navigator на 30 дней.',
    'premium',
    399,
    30,
    '[
      "Безлимитный экспорт DV-фото 600×600 px",
      "Семейный режим — проверка до 8 фото за раз",
      "AI-помощник — 20 вопросов в сутки",
      "Полная Библиотека руководств"
    ]'::jsonb,
    true,
    20
  ),
  (
    'winner_plus_30d',
    'Winner Plus',
    'Для победителей DV: расширенный доступ и персональный маршрут на 30 дней.',
    'winner_plus',
    1199,
    30,
    '[
      "Все возможности тарифа «Семейный и полный доступ»",
      "Закрытый Winner Center",
      "Персональный маршрут по DS-260, документам, медосмотру и интервью"
    ]'::jsonb,
    true,
    30
  )
on conflict (product_key) do update
  set title = excluded.title,
      description = excluded.description,
      tier = excluded.tier,
      price_stars = excluded.price_stars,
      duration_days = excluded.duration_days,
      features = excluded.features,
      active = excluded.active,
      sort_order = excluded.sort_order,
      updated_at = now();

-- Higher tiers include lower access. An active Premium user can upgrade to Winner Plus.
create or replace function public.dv_has_current_access(p_required_tier text)
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog
as $$
  select
    exists (
      select 1
      from public.admin_users a
      where a.user_id = auth.uid()
    )
    or case
      when p_required_tier = 'winner_plus' then exists (
        select 1
        from public.dv_user_entitlements e
        where e.user_id = auth.uid()
          and e.tier = 'winner_plus'
          and e.starts_at <= now()
          and e.expires_at > now()
      )
      when p_required_tier = 'premium' then exists (
        select 1
        from public.dv_user_entitlements e
        where e.user_id = auth.uid()
          and e.tier in ('premium', 'winner_plus')
          and e.starts_at <= now()
          and e.expires_at > now()
      )
      when p_required_tier = 'photo_pass' then exists (
        select 1
        from public.dv_user_entitlements e
        where e.user_id = auth.uid()
          and e.tier in ('photo_pass', 'premium', 'winner_plus')
          and e.starts_at <= now()
          and e.expires_at > now()
      )
      else false
    end;
$$;
revoke all on function public.dv_has_current_access(text) from public, anon;
grant execute on function public.dv_has_current_access(text) to authenticated;

-- Preserve server-only order completion and existing Telegram charge validation.
create or replace function public.complete_dv_stars_order(
  p_invoice_payload text,
  p_telegram_payment_charge_id text,
  p_telegram_id text,
  p_currency text,
  p_total_amount integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.dv_payment_orders%rowtype;
  v_now timestamptz := now();
  v_existing_expiry timestamptz;
  v_start timestamptz;
  v_end timestamptz;
begin
  select * into v_order
  from public.dv_payment_orders
  where invoice_payload = p_invoice_payload
  for update;

  if not found then raise exception 'Payment order not found'; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_order.user_id::text, 0));

  if v_order.status = 'paid' then
    return jsonb_build_object('ok', true, 'already_processed', true, 'order_id', v_order.id);
  end if;
  if v_order.status <> 'pending' then raise exception 'Payment order is not pending'; end if;
  if v_order.telegram_id <> p_telegram_id then raise exception 'Telegram user does not match order'; end if;
  if p_currency <> 'XTR' or v_order.currency <> 'XTR' then raise exception 'Unexpected payment currency'; end if;
  if p_total_amount <> v_order.amount_stars then raise exception 'Payment amount does not match order'; end if;
  if p_telegram_payment_charge_id is null or length(p_telegram_payment_charge_id) < 4 then
    raise exception 'Missing Telegram payment charge id';
  end if;

  select max(expires_at) into v_existing_expiry
  from public.dv_user_entitlements
  where user_id = v_order.user_id
    and starts_at <= v_now
    and expires_at > v_now
    and (
      (v_order.tier = 'photo_pass' and tier in ('photo_pass', 'premium', 'winner_plus'))
      or (v_order.tier = 'premium' and tier in ('premium', 'winner_plus'))
      or (v_order.tier = 'winner_plus' and tier = 'winner_plus')
    );

  if v_existing_expiry is not null and v_existing_expiry > v_now then
    raise exception 'An active entitlement already exists for this access level';
  end if;

  v_start := v_now;
  v_end := v_now + make_interval(days => v_order.duration_days);

  update public.dv_payment_orders
     set status = 'paid',
         telegram_payment_charge_id = p_telegram_payment_charge_id,
         paid_at = v_now
   where id = v_order.id;

  insert into public.dv_user_entitlements
    (user_id, tier, starts_at, expires_at, last_order_id, updated_at)
  values
    (v_order.user_id, v_order.tier, v_start, v_end, v_order.id, v_now)
  on conflict (user_id, tier) do update
    set starts_at = excluded.starts_at,
        expires_at = excluded.expires_at,
        last_order_id = excluded.last_order_id,
        updated_at = excluded.updated_at;

  return jsonb_build_object('ok', true, 'order_id', v_order.id, 'tier', v_order.tier, 'expires_at', v_end);
end;
$$;
revoke all on function public.complete_dv_stars_order(text, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.complete_dv_stars_order(text, text, text, text, integer) to service_role;

-- Expand the existing service-role-only administrator RPC without changing its audit behavior.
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

-- Free accounts receive two questions; the API passes 20 when a Premium/Winner Plus
-- entitlement is verified server-side. Preserve the private usage ledger and grants.
create or replace function private.consume_dv_ai_assistant_quota(
  p_user_id uuid,
  p_daily_limit integer default 2
)
returns table (allowed boolean, used integer, resets_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_usage_day date := (now() at time zone 'UTC')::date;
  v_used integer;
begin
  if p_user_id is null or p_daily_limit is null or p_daily_limit < 1 or p_daily_limit > 100 then
    raise exception 'Invalid AI assistant quota arguments';
  end if;

  insert into private.dv_ai_assistant_usage (user_id, usage_day, request_count, updated_at)
  values (p_user_id, v_usage_day, 1, now())
  on conflict (user_id, usage_day)
  do update
    set request_count = private.dv_ai_assistant_usage.request_count + 1,
        updated_at = now()
    where private.dv_ai_assistant_usage.request_count < p_daily_limit
  returning request_count into v_used;

  if v_used is null then
    select usage.request_count into v_used
      from private.dv_ai_assistant_usage as usage
     where usage.user_id = p_user_id and usage.usage_day = v_usage_day;
    return query select false, coalesce(v_used, 0), ((v_usage_day + 1)::timestamp at time zone 'UTC');
  else
    return query select true, v_used, ((v_usage_day + 1)::timestamp at time zone 'UTC');
  end if;
end;
$function$;
revoke all on function private.consume_dv_ai_assistant_quota(uuid, integer) from public, anon, authenticated;
grant execute on function private.consume_dv_ai_assistant_quota(uuid, integer) to service_role;

create or replace function public.consume_dv_ai_assistant_quota(
  p_user_id uuid,
  p_daily_limit integer default 2
)
returns table (allowed boolean, used integer, resets_at timestamptz)
language sql
security invoker
set search_path = ''
as $function$
  select * from private.consume_dv_ai_assistant_quota(p_user_id, p_daily_limit);
$function$;
revoke all on function public.consume_dv_ai_assistant_quota(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_dv_ai_assistant_quota(uuid, integer) to service_role;

comment on table public.dv_products is 'Three one-time DV Navigator digital products sold with Telegram Stars';
comment on table public.dv_payment_orders is 'Auditable Telegram Stars payment ledger; never trust client-side payment status';
comment on table public.dv_user_entitlements is 'Server-issued time-limited photo_pass, premium and winner_plus access rights';

commit;
