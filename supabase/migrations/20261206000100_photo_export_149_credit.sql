-- One-time 149 Telegram Stars credit for a single prepared DV photo.
-- This product never creates or extends a row in dv_user_entitlements.

create extension if not exists pgcrypto;

alter table public.dv_payment_orders
  add column if not exists pre_checkout_at timestamptz;

insert into public.dv_products
  (product_key, title, description, tier, price_stars, duration_days, features, active, sort_order)
values
  ('photo_export_149', 'Один готовый DV JPEG', 'Один экспорт: кадрирование 600×600 px, JPEG и сжатие до 240 КБ. Без ретуши и замены фона.', 'photo_pass', 149, 1,
   '["Один готовый JPEG 600×600 px", "Сжатие до 240 КБ", "Без ретуши лица и замены фона", "Разовая покупка без автопродления"]'::jsonb,
   false, 5)
on conflict (product_key) do update
  set title = excluded.title,
      description = excluded.description,
      tier = excluded.tier,
      price_stars = excluded.price_stars,
      duration_days = excluded.duration_days,
      features = excluded.features,
      active = false,
      sort_order = excluded.sort_order,
      updated_at = now();

create table if not exists public.dv_photo_export_credits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  order_id uuid not null unique references public.dv_payment_orders(id) on delete cascade,
  status text not null default 'available'
    check (status in ('available', 'reserved', 'consumed', 'revoked', 'refund_pending')),
  reserved_at timestamptz,
  reserved_until timestamptz,
  consumed_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists dv_photo_export_credits_user_status_idx
  on public.dv_photo_export_credits(user_id, status, created_at desc);

alter table public.dv_photo_export_credits enable row level security;
revoke all on public.dv_photo_export_credits from anon, authenticated;
grant all on public.dv_photo_export_credits to service_role;

create or replace function public.validate_dv_photo_export_precheckout(
  p_invoice_payload text,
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
  v_product public.dv_products%rowtype;
begin
  select * into v_order
  from public.dv_payment_orders
  where invoice_payload = p_invoice_payload
  for update;

  if not found then return jsonb_build_object('ok', false, 'reason', 'order_not_found'); end if;
  perform pg_advisory_xact_lock(hashtextextended(v_order.user_id::text, 701));
  if v_order.status <> 'pending' then return jsonb_build_object('ok', false, 'reason', 'order_not_pending'); end if;
  if v_order.product_key <> 'photo_export_149' then return jsonb_build_object('ok', false, 'reason', 'wrong_product'); end if;
  if v_order.telegram_id <> p_telegram_id then return jsonb_build_object('ok', false, 'reason', 'telegram_user_mismatch'); end if;
  if p_currency <> 'XTR' or v_order.currency <> 'XTR' then return jsonb_build_object('ok', false, 'reason', 'currency_mismatch'); end if;
  if p_total_amount <> 149 or v_order.amount_stars <> 149 then return jsonb_build_object('ok', false, 'reason', 'amount_mismatch'); end if;

  select * into v_product
  from public.dv_products
  where product_key = 'photo_export_149' and active = true
  for share;

  if not found or v_product.price_stars <> 149 or v_product.tier <> 'photo_pass' then
    return jsonb_build_object('ok', false, 'reason', 'product_catalog_mismatch');
  end if;

  update public.dv_photo_export_credits
     set status = 'available', reserved_at = null, reserved_until = null, updated_at = now()
   where user_id = v_order.user_id
     and status = 'reserved'
     and reserved_until <= now();

  if exists (
    select 1 from public.dv_photo_export_credits
    where user_id = v_order.user_id and status in ('available', 'reserved')
  ) then
    return jsonb_build_object('ok', false, 'reason', 'photo_credit_exists');
  end if;

  if exists (
    select 1 from public.dv_payment_orders other
    where other.user_id = v_order.user_id
      and other.id <> v_order.id
      and other.status = 'pending'
      and other.product_key = 'photo_export_149'
      and other.pre_checkout_at > now() - interval '10 minutes'
  ) then
    return jsonb_build_object('ok', false, 'reason', 'another_invoice_in_checkout');
  end if;

  update public.dv_payment_orders
     set pre_checkout_at = now()
   where id = v_order.id;

  return jsonb_build_object('ok', true, 'order_id', v_order.id);
end;
$$;

create or replace function public.complete_dv_photo_export_order(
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
  v_credit_id uuid;
begin
  select * into v_order
  from public.dv_payment_orders
  where invoice_payload = p_invoice_payload
  for update;

  if not found then raise exception 'Photo export payment order not found'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_order.user_id::text, 701));

  if v_order.status = 'paid' then
    select id into v_credit_id from public.dv_photo_export_credits where order_id = v_order.id;
    if v_credit_id is not null then
      return jsonb_build_object('ok', true, 'already_processed', true, 'order_id', v_order.id);
    end if;
    raise exception 'Paid photo export order has no credit row';
  end if;

  if v_order.status <> 'pending' then raise exception 'Photo export order is not pending'; end if;
  if v_order.product_key <> 'photo_export_149' then raise exception 'Unexpected product for photo export'; end if;
  if v_order.pre_checkout_at is null then raise exception 'Photo export pre-checkout was not validated'; end if;
  if v_order.telegram_id <> p_telegram_id then raise exception 'Telegram user does not match photo order'; end if;
  if p_currency <> 'XTR' or v_order.currency <> 'XTR' then raise exception 'Unexpected payment currency'; end if;
  if p_total_amount <> 149 or v_order.amount_stars <> 149 then raise exception 'Photo export payment amount mismatch'; end if;
  if p_telegram_payment_charge_id is null or length(p_telegram_payment_charge_id) < 4 then raise exception 'Missing Telegram payment charge id'; end if;

  update public.dv_payment_orders
     set status = 'paid',
         telegram_payment_charge_id = p_telegram_payment_charge_id,
         paid_at = now()
   where id = v_order.id;

  insert into public.dv_photo_export_credits(user_id, order_id, status)
  values (v_order.user_id, v_order.id, 'available')
  returning id into v_credit_id;

  return jsonb_build_object('ok', true, 'order_id', v_order.id, 'credit_id', v_credit_id, 'status', 'available');
end;
$$;

create or replace function public.reserve_dv_photo_export_credit(
  p_user_id uuid,
  p_order_id uuid default null,
  p_telegram_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_credit public.dv_photo_export_credits%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 701));
  update public.dv_photo_export_credits
     set status = 'available', reserved_at = null, reserved_until = null, updated_at = now()
   where user_id = p_user_id and status = 'reserved' and reserved_until <= now();

  if p_order_id is null then
    select * into v_credit
    from public.dv_photo_export_credits
    where user_id = p_user_id and status in ('available', 'reserved')
    order by created_at desc
    limit 1
    for update;
  else
    select * into v_credit
    from public.dv_photo_export_credits
    where user_id = p_user_id and order_id = p_order_id and status in ('available', 'reserved')
    for update;
  end if;

  if not found then return jsonb_build_object('ok', false, 'reason', 'credit_not_found'); end if;

  if p_telegram_id is not null and not exists (
    select 1
    from public.dv_payment_orders o
    where o.id = v_credit.order_id
      and o.user_id = p_user_id
      and o.telegram_id = p_telegram_id
      and o.status = 'paid'
      and o.product_key = 'photo_export_149'
  ) then
    return jsonb_build_object('ok', false, 'reason', 'credit_not_found');
  end if;

  if v_credit.status = 'available' then
    update public.dv_photo_export_credits
       set status = 'reserved',
           reserved_at = now(),
           reserved_until = now() + interval '20 minutes',
           updated_at = now()
     where id = v_credit.id
     returning * into v_credit;
  end if;

  return jsonb_build_object('ok', true, 'order_id', v_credit.order_id, 'status', v_credit.status);
end;
$$;

create or replace function public.release_dv_photo_export_credit(
  p_user_id uuid,
  p_order_id uuid,
  p_telegram_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_credit public.dv_photo_export_credits%rowtype;
begin
  update public.dv_photo_export_credits c
     set status = 'available',
         reserved_at = null,
         reserved_until = null,
         updated_at = now()
   where c.user_id = p_user_id
     and c.order_id = p_order_id
     and c.status = 'reserved'
     and exists (
       select 1 from public.dv_payment_orders o
       where o.id = c.order_id
         and o.user_id = p_user_id
         and o.status = 'paid'
         and (p_telegram_id is null or o.telegram_id = p_telegram_id)
     )
  returning * into v_credit;

  if not found then
    if exists (select 1 from public.dv_photo_export_credits where user_id = p_user_id and order_id = p_order_id and status = 'available') then
      return jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', 'available');
    end if;
    return jsonb_build_object('ok', false, 'reason', 'credit_not_found');
  end if;

  return jsonb_build_object('ok', true, 'order_id', v_credit.order_id, 'status', 'available');
end;
$$;

create or replace function public.consume_dv_photo_export_credit(
  p_user_id uuid,
  p_order_id uuid,
  p_telegram_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_credit public.dv_photo_export_credits%rowtype;
begin
  update public.dv_photo_export_credits c
     set status = 'consumed',
         consumed_at = now(),
         reserved_until = null,
         updated_at = now()
   where c.user_id = p_user_id
     and c.order_id = p_order_id
     and c.status = 'reserved'
     and c.reserved_until > now()
     and exists (
       select 1 from public.dv_payment_orders o
       where o.id = c.order_id
         and o.user_id = p_user_id
         and o.status = 'paid'
         and (p_telegram_id is null or o.telegram_id = p_telegram_id)
     )
  returning * into v_credit;

  if found then
    return jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', 'consumed');
  end if;

  if exists (select 1 from public.dv_photo_export_credits where user_id = p_user_id and order_id = p_order_id and status = 'consumed') then
    return jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', 'consumed', 'already_consumed', true);
  end if;
  return jsonb_build_object('ok', false, 'reason', 'credit_expired');
end;
$$;

create or replace function public.begin_dv_photo_export_refund(
  p_user_id uuid,
  p_order_id uuid,
  p_telegram_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.dv_payment_orders%rowtype;
  v_credit public.dv_photo_export_credits%rowtype;
begin
  select * into v_order
  from public.dv_payment_orders
  where id = p_order_id;
  if not found or v_order.user_id <> p_user_id then
    return jsonb_build_object('ok', false, 'reason', 'order_not_found');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 701));
  select * into v_order
  from public.dv_payment_orders
  where id = p_order_id
  for update;

  if v_order.status <> 'paid' then
    return jsonb_build_object('ok', false, 'reason', 'order_not_paid');
  end if;
  if v_order.product_key <> 'photo_export_149' then
    return jsonb_build_object('ok', false, 'reason', 'wrong_product');
  end if;
  if v_order.telegram_id <> p_telegram_id then
    return jsonb_build_object('ok', false, 'reason', 'telegram_user_mismatch');
  end if;

  select * into v_credit
  from public.dv_photo_export_credits
  where order_id = p_order_id and user_id = p_user_id
  for update;

  if not found then return jsonb_build_object('ok', false, 'reason', 'credit_not_found'); end if;
  if v_credit.status = 'consumed' then return jsonb_build_object('ok', false, 'reason', 'credit_consumed'); end if;
  if v_credit.status = 'revoked' then return jsonb_build_object('ok', false, 'reason', 'credit_revoked'); end if;
  if v_credit.status = 'reserved' then return jsonb_build_object('ok', false, 'reason', 'credit_in_use'); end if;
  if v_credit.status = 'refund_pending' then return jsonb_build_object('ok', false, 'reason', 'refund_pending'); end if;
  if v_credit.status <> 'available' then return jsonb_build_object('ok', false, 'reason', 'credit_not_available'); end if;

  update public.dv_photo_export_credits
     set status = 'refund_pending', reserved_at = null, reserved_until = null, updated_at = now()
   where id = v_credit.id;

  return jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', 'refund_pending');
end;
$$;

create or replace function public.cancel_dv_photo_export_refund(
  p_user_id uuid,
  p_order_id uuid,
  p_telegram_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.dv_payment_orders%rowtype;
  v_credit public.dv_photo_export_credits%rowtype;
begin
  select * into v_order
  from public.dv_payment_orders
  where id = p_order_id;
  if not found or v_order.user_id <> p_user_id then
    return jsonb_build_object('ok', false, 'reason', 'order_not_found');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 701));
  select * into v_order
  from public.dv_payment_orders
  where id = p_order_id
  for update;

  if v_order.status <> 'paid' or v_order.telegram_id <> p_telegram_id then
    return jsonb_build_object('ok', false, 'reason', 'order_not_paid');
  end if;

  update public.dv_photo_export_credits
     set status = 'available', reserved_at = null, reserved_until = null, updated_at = now()
   where user_id = p_user_id
     and order_id = p_order_id
     and status = 'refund_pending'
  returning * into v_credit;

  if not found then return jsonb_build_object('ok', false, 'reason', 'refund_not_pending'); end if;
  return jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', 'available');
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
  v_credit public.dv_photo_export_credits%rowtype;
begin
  select * into v_order
  from public.dv_payment_orders
  where id = p_order_id;
  if not found then raise exception 'Payment order not found'; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_order.user_id::text, 701));
  select * into v_order
  from public.dv_payment_orders
  where id = p_order_id
  for update;

  if v_order.status = 'refunded' then
    return jsonb_build_object('ok', true, 'already_refunded', true);
  end if;
  if v_order.status <> 'paid' then raise exception 'Only paid orders can be refunded'; end if;

  if v_order.product_key = 'photo_export_149' then
    select * into v_credit
    from public.dv_photo_export_credits
    where order_id = p_order_id
    for update;
    if not found then raise exception 'Photo export credit not found'; end if;
    if v_credit.status = 'consumed' then
      raise exception 'Photo export was already consumed and cannot be automatically refunded';
    end if;
    if v_credit.status <> 'refund_pending' then
      raise exception 'Photo export refund was not atomically reserved';
    end if;
    update public.dv_photo_export_credits
       set status = 'revoked', revoked_at = now(), reserved_until = null, updated_at = now()
     where order_id = p_order_id;
  else
    -- Preserve the existing Agency add-on refund guard.
    if v_order.plan_id = 'agency_pack_25' then
      if exists (
        select 1 from private.dv_agency_profile_packs p
        where p.order_id = v_order.id and p.profiles_used_count > 0
      ) then
        raise exception 'An Agency add-on pack cannot be refunded after any of its profile slots have been used';
      end if;
      update private.dv_agency_profile_packs
         set status = 'refunded', updated_at = now()
       where order_id = v_order.id and status = 'active';
    end if;

    update public.dv_user_entitlements
       set expires_at = least(expires_at, now()),
           status = 'expired',
           updated_at = now()
     where user_id = v_order.user_id
       and tier = v_order.tier
       and last_order_id = v_order.id;
  end if;

  update public.dv_payment_orders
     set status = 'refunded', refunded_at = now()
   where id = p_order_id;

  return jsonb_build_object('ok', true, 'order_id', p_order_id);
end;
$$;

revoke all on function public.validate_dv_photo_export_precheckout(text,text,text,integer) from public, anon, authenticated;
revoke all on function public.complete_dv_photo_export_order(text,text,text,text,integer) from public, anon, authenticated;
revoke all on function public.reserve_dv_photo_export_credit(uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.release_dv_photo_export_credit(uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.consume_dv_photo_export_credit(uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.begin_dv_photo_export_refund(uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.cancel_dv_photo_export_refund(uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.refund_dv_stars_order(uuid) from public, anon, authenticated;

grant execute on function public.validate_dv_photo_export_precheckout(text,text,text,integer) to service_role;
grant execute on function public.complete_dv_photo_export_order(text,text,text,text,integer) to service_role;
grant execute on function public.reserve_dv_photo_export_credit(uuid,uuid,text) to service_role;
grant execute on function public.release_dv_photo_export_credit(uuid,uuid,text) to service_role;
grant execute on function public.consume_dv_photo_export_credit(uuid,uuid,text) to service_role;
grant execute on function public.begin_dv_photo_export_refund(uuid,uuid,text) to service_role;
grant execute on function public.cancel_dv_photo_export_refund(uuid,uuid,text) to service_role;
grant execute on function public.refund_dv_stars_order(uuid) to service_role;

comment on table public.dv_photo_export_credits is 'One-time 149 Telegram Stars credits for a single prepared DV JPEG; no plan entitlement is created.';
