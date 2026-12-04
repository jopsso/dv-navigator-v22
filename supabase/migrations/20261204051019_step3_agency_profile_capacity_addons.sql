begin;
create table if not exists private.dv_agency_profile_packs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  order_id uuid not null unique references public.dv_payment_orders(id) on delete restrict,
  expires_at timestamptz not null,
  profiles_used_count integer not null default 0 check(profiles_used_count between 0 and 25),
  status text not null default 'active' check(status in ('active','refunded')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists dv_agency_profile_packs_user_expiry_idx
  on private.dv_agency_profile_packs(user_id,expires_at,created_at) where status='active';
alter table private.dv_agency_profile_packs enable row level security;
revoke all on table private.dv_agency_profile_packs from public,anon,authenticated;
grant all on table private.dv_agency_profile_packs to service_role;
alter table public.dv_user_entitlements
  drop constraint if exists dv_user_entitlements_used_profiles_count_check;
alter table public.dv_user_entitlements
  add constraint dv_user_entitlements_used_profiles_count_check check(used_profiles_count between 0 and 250);
CREATE OR REPLACE FUNCTION private.claim_dv_profile_slot(p_user_id uuid, p_profile_slot_id text, p_display_name text, p_role text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_entitlement public.dv_user_entitlements%rowtype;
  v_plan_id text;
  v_max_profiles integer;
  v_used integer;
  v_slots jsonb;
  v_slot jsonb;
  v_agency_pack_id uuid;
  v_role text := lower(coalesce(nullif(trim(p_role),''),'applicant'));
begin
  if p_user_id is null
     or p_profile_slot_id is null
     or length(trim(p_profile_slot_id)) < 1
     or length(trim(p_profile_slot_id)) > 128 then
    raise exception 'Invalid profile slot arguments';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 20261205));

  select e.*
    into v_entitlement
    from public.dv_user_entitlements e
    left join public.dv_plan_catalog p on p.plan_id = e.plan_id
   where e.user_id = p_user_id
     and e.status = 'active'
     and e.starts_at <= now()
     and e.expires_at > now()
   order by coalesce(p.purchase_rank,
     case e.tier when 'photo_pass' then 10 when 'premium' then 20 when 'winner_plus' then 30 else 0 end) desc
   limit 1
   for update of e;

  if not found then
    return jsonb_build_object('ok',false,'code','PHOTO_EXPORT_NOT_ALLOWED','plan_id','free','max_profiles',0,'used_profiles_count',0);
  end if;

  v_plan_id := coalesce(v_entitlement.plan_id,
    case v_entitlement.tier when 'photo_pass' then 'solo_season' when 'premium' then 'family_season' when 'winner_plus' then 'winner_60d' end,
    'free');
  v_max_profiles := v_entitlement.max_profiles
    + case when v_plan_id = 'agency_pack_25' then (
      select count(*)::integer * 25 from private.dv_agency_profile_packs p
      where p.user_id = p_user_id and p.status = 'active'
        and p.expires_at > now() and p.expires_at = v_entitlement.expires_at
    ) else 0 end;
  if v_max_profiles <= 0 then
    v_max_profiles := case v_plan_id when 'solo_season' then 1 when 'family_season' then 8 when 'winner_60d' then 8 when 'agency_pack_25' then 25 else 0 end;
  end if;

  if v_plan_id = 'solo_season' and v_role <> 'applicant' then
    return jsonb_build_object('ok',false,'code','SLOTS_LIMIT_REACHED','plan_id',v_plan_id,'max_profiles',1,'used_profiles_count',greatest(v_entitlement.used_profiles_count,1));
  elsif v_plan_id = 'agency_pack_25' then
    if v_role <> 'client' then v_role := 'client'; end if;
  elsif v_role not in ('applicant','spouse','child') then
    return jsonb_build_object('ok',false,'code','INVALID_PROFILE_ROLE','plan_id',v_plan_id);
  end if;

  v_slots := coalesce(v_entitlement.profile_slots,'[]'::jsonb);
  v_used := greatest(coalesce(v_entitlement.used_profiles_count,0), jsonb_array_length(v_slots));

  select value into v_slot
    from jsonb_array_elements(v_slots) as slot(value)
   where value->>'profile_slot_id' = trim(p_profile_slot_id)
   limit 1;

  if v_slot is not null then
    return jsonb_build_object('ok',true,'already_claimed',true,'plan_id',v_plan_id,'profile_slot_id',trim(p_profile_slot_id),'max_profiles',v_max_profiles,'used_profiles_count',v_used);
  end if;

  if v_plan_id = 'agency_pack_25' and v_used >= v_entitlement.max_profiles then
    select p.id into v_agency_pack_id
      from private.dv_agency_profile_packs p
     where p.user_id = p_user_id and p.status = 'active'
       and p.expires_at > now() and p.expires_at = v_entitlement.expires_at
       and p.profiles_used_count < 25
     order by p.created_at asc limit 1 for update;
    if not found then
      return jsonb_build_object('ok',false,'code','SLOTS_LIMIT_REACHED','plan_id',v_plan_id,'max_profiles',v_max_profiles,'used_profiles_count',v_used);
    end if;
    update private.dv_agency_profile_packs
       set profiles_used_count = profiles_used_count + 1, updated_at = now()
     where id = v_agency_pack_id;
  end if;

  if v_max_profiles <= 0 or (v_plan_id = 'solo_season' and v_used >= 1) or v_used >= v_max_profiles then
    return jsonb_build_object('ok',false,'code','SLOTS_LIMIT_REACHED','plan_id',v_plan_id,'max_profiles',v_max_profiles,'used_profiles_count',v_used);
  end if;

  v_slots := v_slots || jsonb_build_array(jsonb_build_object(
    'profile_slot_id',trim(p_profile_slot_id),
    'display_name',left(coalesce(trim(p_display_name),''),120),
    'role',v_role,
    'agency_pack_id',v_agency_pack_id,
    'claimed_at',now()
  ));

  update public.dv_user_entitlements
     set profile_slots = v_slots,
         used_profiles_count = v_used + 1,
         updated_at = now()
   where user_id = p_user_id and tier = v_entitlement.tier;

  return jsonb_build_object('ok',true,'plan_id',v_plan_id,'profile_slot_id',trim(p_profile_slot_id),'max_profiles',v_max_profiles,'used_profiles_count',v_used + 1);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.validate_dv_stars_precheckout(p_invoice_payload text, p_telegram_id text, p_currency text, p_total_amount integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_order public.dv_payment_orders%rowtype;
  v_plan public.dv_plan_catalog%rowtype;
  v_current_plan_id text;
  v_current_rank integer := 0;
  v_agency_base_limit integer := 0;
  v_agency_used integer := 0;
  v_agency_pack_count integer := 0;
  v_agency_capacity integer := 0;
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

    if v_order.plan_id = 'agency_pack_25' and v_current_plan_id = 'agency_pack_25' then
      select e.max_profiles,e.used_profiles_count into v_agency_base_limit,v_agency_used
        from public.dv_user_entitlements e
       where e.user_id=v_order.user_id and e.plan_id='agency_pack_25'
         and e.status='active' and e.starts_at<=now() and e.expires_at>now()
       for update;
      if not found then return jsonb_build_object('ok',false,'reason','agency_entitlement_not_found'); end if;
      select count(*)::integer into v_agency_pack_count
        from private.dv_agency_profile_packs p
       where p.user_id=v_order.user_id and p.status='active' and p.expires_at>now()
         and p.expires_at=(select e.expires_at from public.dv_user_entitlements e
                           where e.user_id=v_order.user_id and e.plan_id='agency_pack_25'
                             and e.status='active' order by e.expires_at desc limit 1);
      v_agency_capacity := v_agency_base_limit + v_agency_pack_count*25;
      if coalesce(v_agency_used,0) < v_agency_capacity then
        return jsonb_build_object('ok',false,'reason','agency_pack_not_exhausted');
      end if;
    elsif (v_order.plan_id = 'agency_pack_25' and v_current_plan_id = 'winner_60d')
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
$function$
;
CREATE OR REPLACE FUNCTION public.complete_dv_stars_order(p_invoice_payload text, p_telegram_payment_charge_id text, p_telegram_id text, p_currency text, p_total_amount integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  v_agency_base_limit integer := 0;
  v_agency_used integer := 0;
  v_agency_pack_count integer := 0;
  v_agency_capacity integer := 0;
  v_agency_expiry timestamptz;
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

    if v_order.plan_id = 'agency_pack_25' and v_current_plan_id = 'agency_pack_25' then
      select e.max_profiles,e.used_profiles_count,e.expires_at
        into v_agency_base_limit,v_agency_used,v_agency_expiry
        from public.dv_user_entitlements e
       where e.user_id=v_order.user_id and e.plan_id='agency_pack_25'
         and e.status='active' and e.starts_at<=v_now and e.expires_at>v_now
       for update;
      if not found then raise exception 'Active Agency 25 entitlement was not found'; end if;
      select count(*)::integer into v_agency_pack_count
        from private.dv_agency_profile_packs p
       where p.user_id=v_order.user_id and p.status='active'
         and p.expires_at>v_now and p.expires_at=v_agency_expiry;
      v_agency_capacity := v_agency_base_limit + v_agency_pack_count*25;
      if coalesce(v_agency_used,0) < v_agency_capacity then
        raise exception 'Agency 25 must use every active profile slot before purchasing another pack';
      end if;
      update public.dv_payment_orders
         set status='paid',telegram_payment_charge_id=p_telegram_payment_charge_id,paid_at=v_now
       where id=v_order.id;
      insert into private.dv_agency_profile_packs(user_id,order_id,expires_at,status)
      values(v_order.user_id,v_order.id,v_agency_expiry,'active');
      return jsonb_build_object('ok',true,'order_id',v_order.id,'plan_id','agency_pack_25',
        'addon_pack',true,'expires_at',v_agency_expiry,
        'max_profiles',v_agency_capacity+25,'used_profiles_count',v_agency_used);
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
      profile_slots = '[]'::jsonb,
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
$function$
;
CREATE OR REPLACE FUNCTION public.refund_dv_stars_order(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_order public.dv_payment_orders%rowtype;
begin
  select * into v_order from public.dv_payment_orders where id = p_order_id for update;
  if not found then raise exception 'Payment order not found'; end if;
  if v_order.status = 'refunded' then
    return jsonb_build_object('ok', true, 'already_refunded', true);
  end if;
  if v_order.status <> 'paid' then raise exception 'Only paid orders can be refunded'; end if;

  if v_order.plan_id = 'agency_pack_25' then
    if exists (select 1 from private.dv_agency_profile_packs p
               where p.order_id=v_order.id and p.profiles_used_count>0) then
      raise exception 'An Agency add-on pack cannot be refunded after any of its profile slots have been used';
    end if;
    update private.dv_agency_profile_packs
       set status='refunded',updated_at=now()
     where order_id=v_order.id and status='active';
  end if;

  update public.dv_payment_orders set status='refunded',refunded_at=now() where id=p_order_id;
  update public.dv_user_entitlements
     set expires_at = least(expires_at, now()),
         status = 'expired',
         updated_at = now()
   where user_id = v_order.user_id and tier = v_order.tier and last_order_id = v_order.id;

  return jsonb_build_object('ok', true, 'order_id', p_order_id);
end;
$function$
;
revoke all on function private.claim_dv_profile_slot(uuid,text,text,text) from public,anon,authenticated;
revoke all on function public.validate_dv_stars_precheckout(text,text,text,integer) from public,anon,authenticated;
revoke all on function public.complete_dv_stars_order(text,text,text,text,integer) from public,anon,authenticated;
revoke all on function public.refund_dv_stars_order(uuid) from public,anon,authenticated;
grant execute on function private.claim_dv_profile_slot(uuid,text,text,text) to service_role;
grant execute on function public.validate_dv_stars_precheckout(text,text,text,integer) to service_role;
grant execute on function public.complete_dv_stars_order(text,text,text,text,integer) to service_role;
grant execute on function public.refund_dv_stars_order(uuid) to service_role;
commit;