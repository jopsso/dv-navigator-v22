-- Five-plan backend catalog, Telegram Stars plan orders, entitlement metadata and plan-aware AI quotas.
-- Existing dv_products, dv_payment_orders and dv_user_entitlements remain the canonical legacy stores.
begin;

create table if not exists public.dv_plan_catalog (
  plan_id text primary key check (plan_id in ('free','solo_season','family_season','winner_60d','agency_pack_25')),
  title text not null,
  description text not null default '',
  price_stars integer not null check (price_stars >= 0),
  old_price_stars integer check (old_price_stars is null or old_price_stars > price_stars),
  duration_type text not null check (duration_type in ('permanent','season','days')),
  duration_days integer check (duration_days is null or (duration_days between 1 and 365)),
  season_end_at timestamptz,
  max_profiles integer not null check (max_profiles between 0 and 25),
  ai_quota_type text not null check (ai_quota_type in ('lifetime','lifetime_bonus','daily')),
  ai_quota_limit integer not null check (ai_quota_limit between 0 and 100),
  library_access text not null check (library_access in ('intro','pre_entry','full')),
  photo_mode text not null check (photo_mode in ('diagnostic_only','export_single','export_family','export_agency')),
  winner_center_access boolean not null default false,
  access_tier text check (access_tier is null or access_tier in ('photo_pass','premium','winner_plus')),
  purchase_rank integer not null default 0,
  active boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint dv_plan_catalog_duration_check check (
    (duration_type = 'permanent' and duration_days is null and season_end_at is null)
    or (duration_type = 'season' and duration_days is null and season_end_at is not null)
    or (duration_type = 'days' and duration_days is not null and season_end_at is null)
  ),
  constraint dv_plan_catalog_free_check check (
    (plan_id = 'free' and price_stars = 0 and access_tier is null and max_profiles = 0)
    or (plan_id <> 'free' and price_stars > 0 and access_tier is not null)
  )
);

alter table public.dv_plan_catalog enable row level security;
revoke all on public.dv_plan_catalog from public, anon, authenticated;
grant select on public.dv_plan_catalog to authenticated;
grant all on public.dv_plan_catalog to service_role;
drop policy if exists "Authenticated users can read active DV plan catalog" on public.dv_plan_catalog;
create policy "Authenticated users can read active DV plan catalog"
  on public.dv_plan_catalog for select to authenticated
  using (active = true);

insert into public.dv_plan_catalog
  (plan_id,title,description,price_stars,old_price_stars,duration_type,duration_days,season_end_at,max_profiles,ai_quota_type,ai_quota_limit,library_access,photo_mode,winner_center_access,access_tier,purchase_rank,active,sort_order)
values
  ('free','Бесплатный','Диагностика одного фото без экспорта; один вводный гайд и превью остальных.',0,null,'permanent',null,null,0,'lifetime',2,'intro','diagnostic_only',false,null,0,true,0),
  ('solo_season','1 Заявитель','Полный сезон DV-2027 для одного заявителя; все четыре руководства до подачи.',249,null,'season',null,'2027-01-15T23:59:59Z',1,'lifetime_bonus',5,'pre_entry','export_single',false,'photo_pass',10,true,10),
  ('family_season','Семья + AI','Полный сезон DV-2027 для семьи до восьми человек; вся Библиотека и 20 AI-вопросов в сутки.',399,499,'season',null,'2027-01-15T23:59:59Z',8,'daily',20,'full','export_family',false,'premium',20,true,20),
  ('winner_60d','Winner Plus','Расширенный маршрут после отбора, DS-260 и интервью на 60 дней.',1499,null,'days',60,null,8,'daily',30,'full','export_family',true,'winner_plus',30,true,30),
  ('agency_pack_25','Агентство 25','Клиентский пакет на 30 дней: до 25 профилей, полная Библиотека и 50 AI-вопросов в сутки.',2499,null,'days',30,null,25,'daily',50,'full','export_agency',false,'premium',40,true,40)
on conflict (plan_id) do update set
  title = excluded.title,
  description = excluded.description,
  price_stars = excluded.price_stars,
  old_price_stars = excluded.old_price_stars,
  duration_type = excluded.duration_type,
  duration_days = excluded.duration_days,
  season_end_at = excluded.season_end_at,
  max_profiles = excluded.max_profiles,
  ai_quota_type = excluded.ai_quota_type,
  ai_quota_limit = excluded.ai_quota_limit,
  library_access = excluded.library_access,
  photo_mode = excluded.photo_mode,
  winner_center_access = excluded.winner_center_access,
  access_tier = excluded.access_tier,
  purchase_rank = excluded.purchase_rank,
  active = excluded.active,
  sort_order = excluded.sort_order,
  updated_at = now();

alter table public.dv_payment_orders
  add column if not exists plan_id text references public.dv_plan_catalog(plan_id),
  add column if not exists reminder_sent_at timestamptz,
  add column if not exists pre_checkout_at timestamptz;

alter table public.dv_user_entitlements
  add column if not exists plan_id text references public.dv_plan_catalog(plan_id),
  add column if not exists status text not null default 'active',
  add column if not exists max_profiles integer not null default 0,
  add column if not exists used_profiles_count integer not null default 0,
  add column if not exists ai_quota_type text not null default 'daily',
  add column if not exists ai_quota_limit integer not null default 20,
  add column if not exists ai_used_count integer not null default 0,
  add column if not exists ai_reset_at timestamptz;

alter table public.dv_user_entitlements
  drop constraint if exists dv_user_entitlements_status_check,
  drop constraint if exists dv_user_entitlements_max_profiles_check,
  drop constraint if exists dv_user_entitlements_used_profiles_count_check,
  drop constraint if exists dv_user_entitlements_ai_quota_type_check,
  drop constraint if exists dv_user_entitlements_ai_quota_limit_check,
  drop constraint if exists dv_user_entitlements_ai_used_count_check;

alter table public.dv_user_entitlements
  add constraint dv_user_entitlements_status_check check (status in ('active','expired')),
  add constraint dv_user_entitlements_max_profiles_check check (max_profiles between 0 and 25),
  add constraint dv_user_entitlements_used_profiles_count_check check (used_profiles_count between 0 and 25),
  add constraint dv_user_entitlements_ai_quota_type_check check (ai_quota_type in ('lifetime','lifetime_bonus','daily')),
  add constraint dv_user_entitlements_ai_quota_limit_check check (ai_quota_limit between 0 and 100),
  add constraint dv_user_entitlements_ai_used_count_check check (ai_used_count between 0 and 100);

update public.dv_user_entitlements
set status = case when expires_at > now() then 'active' else 'expired' end,
    max_profiles = case when tier = 'photo_pass' then 1 else 8 end,
    ai_quota_type = 'daily',
    ai_quota_limit = case when tier = 'winner_plus' then 20 when tier = 'premium' then 20 else 2 end,
    ai_reset_at = case
      when expires_at > now()
        then ((date_trunc('day', now() at time zone 'UTC') + interval '1 day') at time zone 'UTC')
      else null
    end,
    updated_at = now();

create index if not exists dv_payment_orders_user_pending_idx
  on public.dv_payment_orders(user_id, status, created_at desc);
create index if not exists dv_payment_orders_plan_id_idx
  on public.dv_payment_orders(plan_id) where plan_id is not null;
create index if not exists dv_user_entitlements_plan_expiry_idx
  on public.dv_user_entitlements(user_id, plan_id, expires_at desc);

-- The new plan keys are valid product foreign keys, but stay inactive in the old
-- product-list UI until the Telegram-only Paywall is delivered in Step 2.
insert into public.dv_products
  (product_key,title,description,tier,price_stars,duration_days,features,active,sort_order)
values
  ('solo_season','1 Заявитель','Сезон DV-2027 · 1 профиль · 5 дополнительных AI-вопросов.', 'photo_pass',249,90,
   '["Сезон DV-2027","1 профиль","5 дополнительных AI-вопросов разово","4 руководства до подачи","Экспорт JPEG 600×600"]'::jsonb,false,101),
  ('family_season','Семья + AI','Сезон DV-2027 · 8 профилей · 20 AI-вопросов в сутки.', 'premium',399,90,
   '["Сезон DV-2027","До 8 профилей","20 AI-вопросов в сутки","Вся Библиотека","Пакетный экспорт JPEG"]'::jsonb,false,102),
  ('winner_60d','Winner Plus','Полный доступ и маршрут после отбора на 60 дней.', 'winner_plus',1499,60,
   '["60 дней","До 8 профилей","30 AI-вопросов в сутки","Вся Библиотека","Winner Center · DS-260 и интервью"]'::jsonb,false,103),
  ('agency_pack_25','Агентство 25','Клиентский пакет на 30 дней.', 'premium',2499,30,
   '["30 дней","До 25 профилей клиентов","50 AI-вопросов в сутки","Вся Библиотека"]'::jsonb,false,104)
on conflict (product_key) do update set
  title = excluded.title,
  description = excluded.description,
  tier = excluded.tier,
  price_stars = excluded.price_stars,
  duration_days = excluded.duration_days,
  features = excluded.features,
  active = false,
  sort_order = excluded.sort_order,
  updated_at = now();

create or replace view public.user_entitlements
with (security_invoker = true)
as
select
  e.user_id,
  coalesce(e.plan_id, case e.tier
    when 'photo_pass' then 'legacy_photo_pass'
    when 'premium' then 'legacy_premium'
    when 'winner_plus' then 'legacy_winner_plus'
    else 'legacy_unknown'
  end) as plan_id,
  case when e.expires_at > now() and e.starts_at <= now() then 'active' else 'expired' end as status,
  e.starts_at,
  e.expires_at,
  e.tier as access_tier,
  e.max_profiles,
  e.used_profiles_count,
  e.ai_quota_type,
  e.ai_quota_limit,
  e.ai_used_count,
  e.ai_reset_at,
  e.last_order_id,
  e.updated_at
from public.dv_user_entitlements e;

create or replace view public.star_payments
with (security_invoker = true)
as
select
  o.id,
  case when o.telegram_id ~ '^[0-9]{1,20}$' then o.telegram_id::bigint else null end as telegram_user_id,
  coalesce(o.plan_id, o.product_key) as plan_id,
  o.amount_stars,
  o.currency,
  o.invoice_payload,
  o.telegram_payment_charge_id,
  o.status,
  o.created_at,
  o.paid_at,
  o.refunded_at,
  o.reminder_sent_at
from public.dv_payment_orders o;

revoke all on public.user_entitlements, public.star_payments from public, anon;
grant select on public.user_entitlements, public.star_payments to authenticated;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table if not exists private.dv_ai_assistant_lifetime_usage (
  user_id uuid primary key references auth.users(id) on delete cascade,
  free_used_count integer not null default 0 check (free_used_count between 0 and 2),
  updated_at timestamptz not null default now()
);
alter table private.dv_ai_assistant_lifetime_usage enable row level security;
revoke all on table private.dv_ai_assistant_lifetime_usage from public, anon, authenticated;
grant all on table private.dv_ai_assistant_lifetime_usage to service_role;

create or replace function public.sync_dv_seasonal_entitlements(p_season_end_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_plans_updated integer := 0;
  v_entitlements_updated integer := 0;
begin
  if p_season_end_at is null or p_season_end_at <= now() then
    raise exception 'Season end date must be a future timestamp';
  end if;

  update public.dv_plan_catalog
     set season_end_at = p_season_end_at, updated_at = now()
   where plan_id in ('solo_season','family_season')
     and duration_type = 'season'
     and season_end_at is distinct from p_season_end_at;
  get diagnostics v_plans_updated = row_count;

  update public.dv_user_entitlements e
     set expires_at = p_season_end_at,
         status = case when p_season_end_at > now() then 'active' else 'expired' end,
         updated_at = now()
   where e.plan_id in ('solo_season','family_season')
     and e.last_order_id is not null
     and (
       e.expires_at is distinct from p_season_end_at
       or e.status is distinct from case when p_season_end_at > now() then 'active' else 'expired' end
     );
  get diagnostics v_entitlements_updated = row_count;

  return jsonb_build_object(
    'ok', true,
    'season_end_at', p_season_end_at,
    'plans_updated', v_plans_updated,
    'entitlements_updated', v_entitlements_updated
  );
end;
$function$;
revoke all on function public.sync_dv_seasonal_entitlements(timestamptz) from public, anon, authenticated;
grant execute on function public.sync_dv_seasonal_entitlements(timestamptz) to service_role;

create or replace function private.consume_dv_plan_ai_quota(
  p_user_id uuid,
  p_plan_id text,
  p_quota_type text,
  p_quota_limit integer
)
returns table (allowed boolean, used integer, remaining integer, resets_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_free_used integer := 0;
  v_plan_used integer := 0;
  v_daily_used integer := 0;
  v_reset_at timestamptz;
  v_consumed_free boolean := false;
  v_allowed boolean := false;
begin
  if p_user_id is null or p_plan_id is null or p_quota_type not in ('lifetime','lifetime_bonus','daily')
     or p_quota_limit is null or p_quota_limit < 1 or p_quota_limit > 100 then
    raise exception 'Invalid plan AI quota arguments';
  end if;

  if p_quota_type = 'lifetime' then
    if p_plan_id <> 'free' or p_quota_limit <> 2 then
      raise exception 'Invalid lifetime quota plan';
    end if;

    insert into private.dv_ai_assistant_lifetime_usage (user_id, free_used_count, updated_at)
    values (p_user_id, 1, now())
    on conflict (user_id) do update
      set free_used_count = private.dv_ai_assistant_lifetime_usage.free_used_count + 1,
          updated_at = now()
      where private.dv_ai_assistant_lifetime_usage.free_used_count < p_quota_limit
    returning free_used_count into v_free_used;

    v_allowed := v_free_used is not null;
    if not v_allowed then
      select usage.free_used_count into v_free_used
      from private.dv_ai_assistant_lifetime_usage usage
      where usage.user_id = p_user_id;
    end if;

    return query select v_allowed, coalesce(v_free_used,0), greatest(p_quota_limit - coalesce(v_free_used,0),0), null::timestamptz;
    return;
  end if;

  if p_quota_type = 'lifetime_bonus' then
    if p_plan_id <> 'solo_season' or p_quota_limit <> 5 then
      raise exception 'Invalid lifetime bonus plan';
    end if;

    insert into private.dv_ai_assistant_lifetime_usage (user_id, free_used_count, updated_at)
    values (p_user_id, 1, now())
    on conflict (user_id) do update
      set free_used_count = private.dv_ai_assistant_lifetime_usage.free_used_count + 1,
          updated_at = now()
      where private.dv_ai_assistant_lifetime_usage.free_used_count < 2
    returning free_used_count into v_free_used;

    v_consumed_free := v_free_used is not null;
    if not v_consumed_free then
      select usage.free_used_count into v_free_used
      from private.dv_ai_assistant_lifetime_usage usage
      where usage.user_id = p_user_id;
    end if;

    select e.ai_used_count into v_plan_used
    from public.dv_user_entitlements e
    where e.user_id = p_user_id
      and e.plan_id = p_plan_id
      and e.starts_at <= now()
      and e.expires_at > now()
    for update;

    if not found then
      raise exception 'Active entitlement for lifetime bonus quota was not found';
    end if;

    if not v_consumed_free then
      update public.dv_user_entitlements e
        set ai_used_count = e.ai_used_count + 1, updated_at = now()
      where e.user_id = p_user_id
        and e.plan_id = p_plan_id
        and e.starts_at <= now()
        and e.expires_at > now()
        and e.ai_used_count < p_quota_limit
      returning e.ai_used_count into v_plan_used;

      v_allowed := v_plan_used is not null;
      if not v_allowed then
        select e.ai_used_count into v_plan_used
        from public.dv_user_entitlements e
        where e.user_id = p_user_id and e.plan_id = p_plan_id;
      end if;
    else
      v_allowed := true;
    end if;

    return query select
      v_allowed,
      coalesce(v_free_used,0) + coalesce(v_plan_used,0),
      greatest(2 - coalesce(v_free_used,0),0) + greatest(p_quota_limit - coalesce(v_plan_used,0),0),
      null::timestamptz;
    return;
  end if;

  select e.ai_used_count, e.ai_reset_at
    into v_daily_used, v_reset_at
  from public.dv_user_entitlements e
  where e.user_id = p_user_id
    and e.starts_at <= now()
    and e.expires_at > now()
    and (
      e.plan_id = p_plan_id
      or (
        e.plan_id is null
        and (
          (p_plan_id = 'legacy_photo_pass' and e.tier = 'photo_pass')
          or (p_plan_id = 'legacy_premium' and e.tier = 'premium')
          or (p_plan_id = 'legacy_winner_plus' and e.tier = 'winner_plus')
        )
      )
    )
  for update;

  if not found then
    raise exception 'Active entitlement for daily AI quota was not found';
  end if;

  if v_reset_at is null or v_reset_at <= now() then
    v_daily_used := 0;
    v_reset_at := ((date_trunc('day', now() at time zone 'UTC') + interval '1 day') at time zone 'UTC');
  end if;

  if v_daily_used >= p_quota_limit then
    update public.dv_user_entitlements
       set ai_used_count = v_daily_used,
           ai_reset_at = v_reset_at,
           ai_quota_limit = p_quota_limit,
           updated_at = now()
     where user_id = p_user_id
       and (
         plan_id = p_plan_id
         or (
           plan_id is null
           and (
             (p_plan_id = 'legacy_photo_pass' and tier = 'photo_pass')
             or (p_plan_id = 'legacy_premium' and tier = 'premium')
             or (p_plan_id = 'legacy_winner_plus' and tier = 'winner_plus')
           )
         )
       );

    return query select false, v_daily_used, 0, v_reset_at;
    return;
  end if;

  v_daily_used := v_daily_used + 1;
  update public.dv_user_entitlements
     set ai_used_count = v_daily_used,
         ai_quota_limit = p_quota_limit,
         ai_reset_at = v_reset_at,
         updated_at = now()
   where user_id = p_user_id
     and (
       plan_id = p_plan_id
       or (
         plan_id is null
         and (
           (p_plan_id = 'legacy_photo_pass' and tier = 'photo_pass')
           or (p_plan_id = 'legacy_premium' and tier = 'premium')
           or (p_plan_id = 'legacy_winner_plus' and tier = 'winner_plus')
         )
       )
     );

  return query select true, v_daily_used, greatest(p_quota_limit - v_daily_used,0), v_reset_at;
end;
$function$;

revoke all on function private.consume_dv_plan_ai_quota(uuid,text,text,integer) from public, anon, authenticated;
grant execute on function private.consume_dv_plan_ai_quota(uuid,text,text,integer) to service_role;

create or replace function public.consume_dv_plan_ai_quota(
  p_user_id uuid,
  p_plan_id text,
  p_quota_type text,
  p_quota_limit integer
)
returns table (allowed boolean, used integer, remaining integer, resets_at timestamptz)
language sql
security invoker
set search_path = ''
as $function$
  select * from private.consume_dv_plan_ai_quota(p_user_id,p_plan_id,p_quota_type,p_quota_limit);
$function$;
revoke all on function public.consume_dv_plan_ai_quota(uuid,text,text,integer) from public, anon, authenticated;
grant execute on function public.consume_dv_plan_ai_quota(uuid,text,text,integer) to service_role;

create or replace function public.validate_dv_stars_precheckout(
  p_invoice_payload text,
  p_telegram_id text,
  p_currency text,
  p_total_amount integer
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_order public.dv_payment_orders%rowtype;
  v_plan public.dv_plan_catalog%rowtype;
  v_current_plan_id text;
  v_current_rank integer := 0;
begin
  select * into v_order
  from public.dv_payment_orders
  where invoice_payload = p_invoice_payload
  for update;

  if not found then return jsonb_build_object('ok',false,'reason','order_not_found'); end if;
  perform pg_advisory_xact_lock(hashtextextended(v_order.user_id::text, 0));

  if v_order.status <> 'pending' then return jsonb_build_object('ok',false,'reason','order_not_pending'); end if;
  if v_order.telegram_id <> p_telegram_id then return jsonb_build_object('ok',false,'reason','telegram_user_mismatch'); end if;
  if p_currency <> 'XTR' or v_order.currency <> 'XTR' then return jsonb_build_object('ok',false,'reason','currency_mismatch'); end if;
  if p_total_amount <> v_order.amount_stars then return jsonb_build_object('ok',false,'reason','amount_mismatch'); end if;

  if exists (
    select 1
    from public.dv_payment_orders other
    where other.user_id = v_order.user_id
      and other.id <> v_order.id
      and other.status = 'pending'
      and other.pre_checkout_at > now() - interval '10 minutes'
  ) then
    return jsonb_build_object('ok',false,'reason','another_invoice_in_checkout');
  end if;

  if v_order.plan_id is not null then
    select * into v_plan from public.dv_plan_catalog
    where plan_id = v_order.plan_id and active = true;
    if not found or v_plan.plan_id = 'free'
       or v_plan.price_stars <> v_order.amount_stars
       or v_plan.access_tier <> v_order.tier
       or (v_plan.duration_type = 'season' and v_plan.season_end_at <= now()) then
      return jsonb_build_object('ok',false,'reason','plan_catalog_mismatch');
    end if;

    select coalesce(e.plan_id,
             case e.tier when 'photo_pass' then 'solo_season'
                         when 'premium' then 'family_season'
                         when 'winner_plus' then 'winner_60d' end),
           coalesce(p.purchase_rank,
             case e.tier when 'photo_pass' then 10 when 'premium' then 20 when 'winner_plus' then 30 else 0 end)
      into v_current_plan_id, v_current_rank
    from public.dv_user_entitlements e
    left join public.dv_plan_catalog p on p.plan_id = e.plan_id
    where e.user_id = v_order.user_id
      and e.starts_at <= now()
      and e.expires_at > now()
    order by coalesce(p.purchase_rank,
      case e.tier when 'photo_pass' then 10 when 'premium' then 20 when 'winner_plus' then 30 else 0 end) desc
    limit 1;

    if (v_order.plan_id = 'agency_pack_25' and v_current_plan_id = 'winner_60d')
       or (v_order.plan_id = 'winner_60d' and v_current_plan_id = 'agency_pack_25')
       or v_current_rank >= v_plan.purchase_rank then
      return jsonb_build_object('ok',false,'reason','plan_conflict');
    end if;
  else
    if exists (
      select 1 from public.dv_user_entitlements e
      where e.user_id = v_order.user_id
        and e.starts_at <= now()
        and e.expires_at > now()
        and (
          (v_order.tier = 'photo_pass' and e.tier in ('photo_pass','premium','winner_plus'))
          or (v_order.tier = 'premium' and e.tier in ('premium','winner_plus'))
          or (v_order.tier = 'winner_plus' and e.tier = 'winner_plus')
        )
    ) then
      return jsonb_build_object('ok',false,'reason','legacy_tier_conflict');
    end if;
  end if;

  update public.dv_payment_orders
     set pre_checkout_at = now()
   where id = v_order.id;

  return jsonb_build_object('ok',true,'order_id',v_order.id);
end;
$function$;
revoke all on function public.validate_dv_stars_precheckout(text,text,text,integer) from public, anon, authenticated;
grant execute on function public.validate_dv_stars_precheckout(text,text,text,integer) to service_role;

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
as $function$
declare
  v_order public.dv_payment_orders%rowtype;
  v_plan public.dv_plan_catalog%rowtype;
  v_now timestamptz := now();
  v_existing_expiry timestamptz;
  v_current_plan_id text;
  v_current_rank integer := 0;
  v_start timestamptz;
  v_end timestamptz;
  v_ai_reset_at timestamptz;
  v_max_profiles integer;
  v_ai_quota_type text;
  v_ai_quota_limit integer;
begin
  select * into v_order
  from public.dv_payment_orders
  where invoice_payload = p_invoice_payload
  for update;

  if not found then raise exception 'Payment order not found'; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_order.user_id::text, 0));

  if v_order.status = 'paid' then
    if v_order.telegram_payment_charge_id = p_telegram_payment_charge_id then
      return jsonb_build_object('ok', true, 'already_processed', true, 'order_id', v_order.id);
    end if;
    raise exception 'Payment order was already completed with a different Telegram charge id';
  end if;
  if v_order.status <> 'pending' then raise exception 'Payment order is not pending'; end if;
  if v_order.plan_id is not null and v_order.pre_checkout_at is null then
    raise exception 'Telegram pre-checkout validation was not recorded';
  end if;
  if v_order.telegram_id <> p_telegram_id then raise exception 'Telegram user does not match order'; end if;
  if p_currency <> 'XTR' or v_order.currency <> 'XTR' then raise exception 'Unexpected payment currency'; end if;
  if p_total_amount <> v_order.amount_stars then raise exception 'Payment amount does not match order'; end if;
  if p_telegram_payment_charge_id is null or length(p_telegram_payment_charge_id) < 4 then
    raise exception 'Missing Telegram payment charge id';
  end if;

  if v_order.plan_id is not null then
    select * into v_plan
      from public.dv_plan_catalog
     where plan_id = v_order.plan_id and active = true;
    if not found or v_plan.plan_id = 'free' then raise exception 'Plan is not available for purchase'; end if;
    if v_order.amount_stars <> v_plan.price_stars or v_order.tier <> v_plan.access_tier then
      raise exception 'Payment order no longer matches the configured plan';
    end if;

    select coalesce(e.plan_id,
           case e.tier when 'photo_pass' then 'solo_season'
                       when 'premium' then 'family_season'
                       when 'winner_plus' then 'winner_60d' end),
           coalesce(p.purchase_rank,
             case e.tier when 'photo_pass' then 10 when 'premium' then 20 when 'winner_plus' then 30 else 0 end)
      into v_current_plan_id, v_current_rank
    from public.dv_user_entitlements e
    left join public.dv_plan_catalog p on p.plan_id = e.plan_id
    where e.user_id = v_order.user_id
      and e.starts_at <= v_now
      and e.expires_at > v_now
    order by coalesce(p.purchase_rank,
      case e.tier when 'photo_pass' then 10 when 'premium' then 20 when 'winner_plus' then 30 else 0 end) desc
    limit 1;

    if (v_order.plan_id = 'agency_pack_25' and v_current_plan_id = 'winner_60d')
       or (v_order.plan_id = 'winner_60d' and v_current_plan_id = 'agency_pack_25') then
      raise exception 'Winner Plus and Agency 25 are mutually exclusive access tracks';
    end if;
    if v_current_rank >= v_plan.purchase_rank then
      raise exception 'An equal or higher plan is already active';
    end if;

    if v_plan.duration_type = 'season' then
      v_end := v_plan.season_end_at;
    elsif v_plan.duration_type = 'days' then
      v_end := v_now + make_interval(days => v_plan.duration_days);
    else
      raise exception 'A permanent plan cannot be purchased';
    end if;
    if v_end is null or v_end <= v_now then raise exception 'Configured plan expiry is not in the future'; end if;

    update public.dv_user_entitlements e
       set expires_at = least(e.expires_at, v_now),
           status = 'expired',
           updated_at = v_now
     where e.user_id = v_order.user_id
       and e.starts_at <= v_now
       and e.expires_at > v_now
       and coalesce((select p.purchase_rank from public.dv_plan_catalog p where p.plan_id = e.plan_id),
         case e.tier when 'photo_pass' then 10 when 'premium' then 20 when 'winner_plus' then 30 else 0 end) < v_plan.purchase_rank;

    v_start := v_now;
    v_max_profiles := v_plan.max_profiles;
    v_ai_quota_type := v_plan.ai_quota_type;
    v_ai_quota_limit := v_plan.ai_quota_limit;
    if v_ai_quota_type = 'daily' then
      v_ai_reset_at := ((date_trunc('day', v_now at time zone 'UTC') + interval '1 day') at time zone 'UTC');
    else
      v_ai_reset_at := null;
    end if;

    update public.dv_payment_orders
       set status = 'paid',
           telegram_payment_charge_id = p_telegram_payment_charge_id,
           paid_at = v_now
     where id = v_order.id;

    insert into public.dv_user_entitlements
      (user_id,tier,plan_id,status,starts_at,expires_at,last_order_id,max_profiles,used_profiles_count,ai_quota_type,ai_quota_limit,ai_used_count,ai_reset_at,updated_at)
    values
      (v_order.user_id,v_order.tier,v_order.plan_id,'active',v_start,v_end,v_order.id,v_max_profiles,0,v_ai_quota_type,v_ai_quota_limit,0,v_ai_reset_at,v_now)
    on conflict (user_id,tier) do update set
      plan_id = excluded.plan_id,
      status = excluded.status,
      starts_at = excluded.starts_at,
      expires_at = excluded.expires_at,
      last_order_id = excluded.last_order_id,
      max_profiles = excluded.max_profiles,
      used_profiles_count = 0,
      ai_quota_type = excluded.ai_quota_type,
      ai_quota_limit = excluded.ai_quota_limit,
      ai_used_count = 0,
      ai_reset_at = excluded.ai_reset_at,
      updated_at = excluded.updated_at;

    return jsonb_build_object(
      'ok',true,'order_id',v_order.id,'plan_id',v_plan.plan_id,
      'tier',v_order.tier,'expires_at',v_end,'max_profiles',v_max_profiles,
      'ai_quota_type',v_ai_quota_type,'ai_quota_limit',v_ai_quota_limit
    );
  end if;

  -- Legacy order path: preserve already-issued historic products and refunds.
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
    (user_id,tier,starts_at,expires_at,last_order_id,status,max_profiles,used_profiles_count,ai_quota_type,ai_quota_limit,ai_used_count,ai_reset_at,updated_at)
  values
    (v_order.user_id,v_order.tier,v_start,v_end,v_order.id,'active',
     case when v_order.tier = 'photo_pass' then 1 else 8 end,0,'daily',
     case when v_order.tier = 'winner_plus' then 20 else 20 end,0,
     ((date_trunc('day', v_now at time zone 'UTC') + interval '1 day') at time zone 'UTC'),v_now)
  on conflict (user_id,tier) do update set
    plan_id = null,
    status = 'active',
    starts_at = excluded.starts_at,
    expires_at = excluded.expires_at,
    last_order_id = excluded.last_order_id,
    max_profiles = excluded.max_profiles,
    used_profiles_count = 0,
    ai_quota_type = excluded.ai_quota_type,
    ai_quota_limit = excluded.ai_quota_limit,
    ai_used_count = 0,
    ai_reset_at = excluded.ai_reset_at,
    updated_at = excluded.updated_at;

  return jsonb_build_object('ok',true,'order_id',v_order.id,'tier',v_order.tier,'expires_at',v_end);
end;
$function$;
revoke all on function public.complete_dv_stars_order(text,text,text,text,integer) from public, anon, authenticated;
grant execute on function public.complete_dv_stars_order(text,text,text,text,integer) to service_role;

create or replace function public.refund_dv_stars_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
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
     set expires_at = least(expires_at, now()),
         status = 'expired',
         updated_at = now()
   where user_id = v_order.user_id and tier = v_order.tier and last_order_id = v_order.id;

  return jsonb_build_object('ok', true, 'order_id', p_order_id);
end;
$function$;
revoke all on function public.refund_dv_stars_order(uuid) from public, anon, authenticated;
grant execute on function public.refund_dv_stars_order(uuid) to service_role;

comment on table public.dv_plan_catalog is 'Authoritative five-plan catalog used for Telegram Mini App entitlements and Stars invoices.';
comment on table public.dv_payment_orders is 'Telegram Stars ledger; supports plan_id while retaining legacy product order history.';
comment on table public.dv_user_entitlements is 'Server-issued entitlements with profile-slot and AI quota metadata.';
comment on view public.user_entitlements is 'RLS-protected compatibility view over dv_user_entitlements.';
comment on view public.star_payments is 'RLS-protected compatibility view over dv_payment_orders.';

commit;
