-- DV Navigator Premium + Telegram Stars
-- Run once in Supabase SQL Editor. Idempotent for tables, policies and seed products.

create extension if not exists pgcrypto;

create table if not exists public.dv_products (
  product_key text primary key,
  title text not null,
  description text not null,
  tier text not null check (tier in ('photo_pass', 'premium', 'winner_plus')),
  price_stars integer not null check (price_stars > 0),
  duration_days integer not null default 30 check (duration_days between 1 and 365),
  features jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.dv_payment_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  telegram_id text not null,
  product_key text not null references public.dv_products(product_key),
  tier text not null check (tier in ('photo_pass', 'premium', 'winner_plus')),
  duration_days integer not null check (duration_days between 1 and 365),
  amount_stars integer not null check (amount_stars > 0),
  currency text not null default 'XTR' check (currency = 'XTR'),
  invoice_payload text not null unique,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'refunded')),
  telegram_payment_charge_id text unique,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  refunded_at timestamptz,
  failure_reason text
);

create index if not exists dv_payment_orders_user_created_idx
  on public.dv_payment_orders(user_id, created_at desc);
create index if not exists dv_payment_orders_pending_idx
  on public.dv_payment_orders(invoice_payload) where status = 'pending';

create table if not exists public.dv_user_entitlements (
  user_id uuid not null references auth.users(id) on delete cascade,
  tier text not null check (tier in ('photo_pass', 'premium', 'winner_plus')),
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_order_id uuid references public.dv_payment_orders(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (user_id, tier)
);

-- Normalize tier constraints when this bootstrap is rerun over an existing project.
alter table public.dv_products drop constraint if exists dv_products_tier_check;
alter table public.dv_products
  add constraint dv_products_tier_check check (tier in ('photo_pass', 'premium', 'winner_plus'));
alter table public.dv_payment_orders drop constraint if exists dv_payment_orders_tier_check;
alter table public.dv_payment_orders
  add constraint dv_payment_orders_tier_check check (tier in ('photo_pass', 'premium', 'winner_plus'));
alter table public.dv_user_entitlements drop constraint if exists dv_user_entitlements_tier_check;
alter table public.dv_user_entitlements
  add constraint dv_user_entitlements_tier_check check (tier in ('photo_pass', 'premium', 'winner_plus'));

alter table public.dv_products enable row level security;
alter table public.dv_payment_orders enable row level security;
alter table public.dv_user_entitlements enable row level security;

revoke all on public.dv_products from anon, authenticated;
revoke all on public.dv_payment_orders from anon, authenticated;
revoke all on public.dv_user_entitlements from anon, authenticated;
grant select on public.dv_products to authenticated;
grant update on public.dv_products to authenticated;
grant select on public.dv_payment_orders to authenticated;
grant select on public.dv_user_entitlements to authenticated;
grant all on public.dv_products to service_role;
grant all on public.dv_payment_orders to service_role;
grant all on public.dv_user_entitlements to service_role;

drop policy if exists "Authenticated users can view active DV products" on public.dv_products;
create policy "Authenticated users can view active DV products"
  on public.dv_products for select to authenticated
  using (active = true or public.is_dv_admin());

drop policy if exists "Admins can update DV products" on public.dv_products;
create policy "Admins can update DV products"
  on public.dv_products for update to authenticated
  using (public.is_dv_admin())
  with check (public.is_dv_admin());

drop policy if exists "Users can view own DV payment orders" on public.dv_payment_orders;
create policy "Users can view own DV payment orders"
  on public.dv_payment_orders for select to authenticated
  using ((select auth.uid()) = user_id or public.is_dv_admin());

drop policy if exists "Users can view own DV entitlements" on public.dv_user_entitlements;
create policy "Users can view own DV entitlements"
  on public.dv_user_entitlements for select to authenticated
  using ((select auth.uid()) = user_id or public.is_dv_admin());

-- Initial product ladder: one-time digital access passes (not auto-renewing).
update public.dv_products set active = false, updated_at = now();
insert into public.dv_products
  (product_key, title, description, tier, price_stars, duration_days, features, active, sort_order)
values
  ('photo_pass_7d', '1 Готовое DV-фото', 'Умное кадрирование и подготовка одного готового DV-фото на 7 дней.', 'photo_pass', 129, 7,
   '["Кадрирование 600×600 px и до 240 kB без ретуши", "Повторный аудит готового JPEG", "Скачивание файла для одного человека"]'::jsonb,
   true, 10),
  ('premium_30d', 'Семейный и полный доступ', 'Хит продаж: полный доступ к инструментам DV Navigator на 30 дней.', 'premium', 399, 30,
   '["Безлимитный экспорт DV-фото 600×600 px", "Семейный режим — до 8 фото за раз", "AI-помощник — 20 вопросов в сутки", "Полная Библиотека руководств"]'::jsonb,
   true, 20),
  ('winner_plus_30d', 'Winner Plus', 'Для победителей DV: расширенный доступ и персональный маршрут на 30 дней.', 'winner_plus', 1199, 30,
   '["Все возможности тарифа «Семейный и полный доступ»", "Закрытый Winner Center", "Персональный маршрут по DS-260, документам, медосмотру и интервью"]'::jsonb,
   true, 30)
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

  if not found then
    raise exception 'Payment order not found';
  end if;

  -- Serialize purchase completion for this user to prevent concurrent duplicate entitlements.
  perform pg_advisory_xact_lock(hashtextextended(v_order.user_id::text, 0));

  if v_order.status = 'paid' then
    return jsonb_build_object('ok', true, 'already_processed', true, 'order_id', v_order.id);
  end if;

  if v_order.status <> 'pending' then
    raise exception 'Payment order is not pending';
  end if;
  if v_order.telegram_id <> p_telegram_id then
    raise exception 'Telegram user does not match order';
  end if;
  if p_currency <> 'XTR' or v_order.currency <> 'XTR' then
    raise exception 'Unexpected payment currency';
  end if;
  if p_total_amount <> v_order.amount_stars then
    raise exception 'Payment amount does not match order';
  end if;
  if p_telegram_payment_charge_id is null or length(p_telegram_payment_charge_id) < 4 then
    raise exception 'Missing Telegram payment charge id';
  end if;

  select max(expires_at) into v_existing_expiry
  from public.dv_user_entitlements
  where user_id = v_order.user_id
    and expires_at > v_now
    and starts_at <= v_now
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
  set status = 'paid', telegram_payment_charge_id = p_telegram_payment_charge_id, paid_at = v_now
  where id = v_order.id;

  insert into public.dv_user_entitlements (user_id, tier, starts_at, expires_at, last_order_id, updated_at)
  values (v_order.user_id, v_order.tier, v_start, v_end, v_order.id, v_now)
  on conflict (user_id, tier) do update
    set starts_at = excluded.starts_at,
        expires_at = excluded.expires_at,
        last_order_id = excluded.last_order_id,
        updated_at = excluded.updated_at;

  return jsonb_build_object('ok', true, 'order_id', v_order.id, 'tier', v_order.tier, 'expires_at', v_end);
end;
$$;

create or replace function public.refund_dv_stars_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.dv_payment_orders%rowtype;
begin
  select * into v_order from public.dv_payment_orders where id = p_order_id for update;
  if not found then raise exception 'Payment order not found'; end if;
  if v_order.status = 'refunded' then
    return jsonb_build_object('ok', true, 'already_refunded', true);
  end if;
  if v_order.status <> 'paid' then raise exception 'Only paid orders can be refunded'; end if;

  update public.dv_payment_orders set status = 'refunded', refunded_at = now() where id = p_order_id;
  update public.dv_user_entitlements
     set expires_at = least(expires_at, now()), updated_at = now()
   where user_id = v_order.user_id and tier = v_order.tier and last_order_id = v_order.id;

  return jsonb_build_object('ok', true, 'order_id', p_order_id);
end;
$$;

revoke all on function public.complete_dv_stars_order(text, text, text, text, integer) from public, anon, authenticated;
revoke all on function public.refund_dv_stars_order(uuid) from public, anon, authenticated;
grant execute on function public.complete_dv_stars_order(text, text, text, text, integer) to service_role;
grant execute on function public.refund_dv_stars_order(uuid) to service_role;

comment on table public.dv_products is 'DV Navigator digital products sold with Telegram Stars';
comment on table public.dv_payment_orders is 'Auditable Telegram Stars payment ledger; never trust client-side payment status';
comment on table public.dv_user_entitlements is 'Server-issued time-limited access rights';

