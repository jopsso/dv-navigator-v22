begin;
alter table public.dv_user_entitlements
  add column if not exists profile_slots jsonb not null default '[]'::jsonb;
alter table public.dv_user_entitlements
  drop constraint if exists dv_user_entitlements_profile_slots_is_array;
alter table public.dv_user_entitlements
  add constraint dv_user_entitlements_profile_slots_is_array check(jsonb_typeof(profile_slots)='array');

create table if not exists private.dv_ai_assistant_reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id text not null,
  quota_bucket text not null check(quota_bucket in ('free_lifetime','solo_bonus','daily','admin_daily')),
  quota_limit integer not null check(quota_limit between 1 and 100),
  status text not null default 'reserved' check(status in ('reserved','committed','released')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default(now()+interval '5 minutes'),
  committed_at timestamptz
);
create index if not exists dv_ai_assistant_reservations_pending_idx
  on private.dv_ai_assistant_reservations(user_id,quota_bucket,plan_id,expires_at)
  where status='reserved';
alter table private.dv_ai_assistant_reservations enable row level security;
revoke all on table private.dv_ai_assistant_reservations from public,anon,authenticated;
grant all on table private.dv_ai_assistant_reservations to service_role;

CREATE OR REPLACE FUNCTION private.reserve_dv_plan_ai_quota(p_user_id uuid, p_plan_id text, p_quota_type text, p_quota_limit integer, p_is_admin boolean DEFAULT false)
 RETURNS TABLE(allowed boolean, reservation_id uuid, used integer, remaining integer, resets_at timestamp with time zone, quota_bucket text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_bucket text;
  v_used integer := 0;
  v_pending integer := 0;
  v_reset_at timestamptz;
  v_entitlement_plan_id text;
  v_effective_limit integer;
begin
  if p_user_id is null or p_plan_id is null
     or p_quota_type not in ('lifetime','lifetime_bonus','daily')
     or p_quota_limit is null or p_quota_limit < 1 or p_quota_limit > 100 then
    raise exception 'Invalid AI quota reservation arguments';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 20261204));

  update private.dv_ai_assistant_reservations r
     set status = 'released'
   where r.user_id = p_user_id
     and r.status = 'reserved'
     and r.expires_at <= now();

  if p_is_admin then
    v_bucket := 'admin_daily';
    v_effective_limit := p_quota_limit;
    select coalesce(u.request_count, 0)
      into v_used
      from private.dv_ai_assistant_usage u
     where u.user_id = p_user_id
       and u.usage_day = (now() at time zone 'UTC')::date;
    v_used := coalesce(v_used, 0);
    v_reset_at := (((now() at time zone 'UTC')::date + 1)::timestamp at time zone 'UTC');
  elsif p_quota_type = 'lifetime' then
    if p_plan_id <> 'free' or p_quota_limit <> 2 then
      raise exception 'Invalid free lifetime quota configuration';
    end if;
    v_bucket := 'free_lifetime';
    v_effective_limit := 2;
    select coalesce(u.free_used_count, 0)
      into v_used
      from private.dv_ai_assistant_lifetime_usage u
     where u.user_id = p_user_id;
    v_used := coalesce(v_used, 0);
  elsif p_quota_type = 'lifetime_bonus' then
    if p_plan_id <> 'solo_season' or p_quota_limit <> 5 then
      raise exception 'Invalid Solo lifetime bonus configuration';
    end if;

    select coalesce(u.free_used_count, 0)
      into v_used
      from private.dv_ai_assistant_lifetime_usage u
     where u.user_id = p_user_id;
    v_used := coalesce(v_used, 0);

    select count(*)::integer
      into v_pending
      from private.dv_ai_assistant_reservations r
     where r.user_id = p_user_id
       and r.quota_bucket = 'free_lifetime'
       and r.status = 'reserved'
       and r.expires_at > now();

    if v_used + v_pending < 2 then
      v_bucket := 'free_lifetime';
      v_effective_limit := 2;
    else
      v_bucket := 'solo_bonus';
      v_effective_limit := p_quota_limit;
      select e.ai_used_count, e.plan_id
        into v_used, v_entitlement_plan_id
        from public.dv_user_entitlements e
       where e.user_id = p_user_id
         and e.plan_id = 'solo_season'
         and e.status = 'active'
         and e.starts_at <= now()
         and e.expires_at > now()
       for update;
      if not found then
        return query select false, null::uuid, coalesce(v_used,0), 0, null::timestamptz, v_bucket;
        return;
      end if;
    end if;
  else
    v_bucket := 'daily';
    v_effective_limit := p_quota_limit;
    select e.ai_used_count, e.ai_reset_at, e.plan_id
      into v_used, v_reset_at, v_entitlement_plan_id
      from public.dv_user_entitlements e
     where e.user_id = p_user_id
       and e.status = 'active'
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
     order by e.expires_at desc
     limit 1
     for update;

    if not found then
      return query select false, null::uuid, 0, 0, null::timestamptz, v_bucket;
      return;
    end if;

    if v_reset_at is null or v_reset_at <= now() then
      v_used := 0;
      v_reset_at := now() + interval '24 hours';
      update public.dv_user_entitlements e
         set ai_used_count = 0,
             ai_reset_at = v_reset_at,
             ai_quota_limit = p_quota_limit,
             updated_at = now()
       where e.user_id = p_user_id
         and (e.plan_id = p_plan_id or (
           e.plan_id is null
           and (
             (p_plan_id = 'legacy_photo_pass' and e.tier = 'photo_pass')
             or (p_plan_id = 'legacy_premium' and e.tier = 'premium')
             or (p_plan_id = 'legacy_winner_plus' and e.tier = 'winner_plus')
           )
         ));
    end if;
  end if;

  select count(*)::integer
    into v_pending
    from private.dv_ai_assistant_reservations r
   where r.user_id = p_user_id
     and r.quota_bucket = v_bucket
     and r.status = 'reserved'
     and r.expires_at > now()
     and (
       v_bucket not in ('daily','solo_bonus')
       or r.plan_id = p_plan_id
     );

  if v_used + v_pending >= v_effective_limit then
    return query
      select false, null::uuid, v_used + v_pending,
             greatest(v_effective_limit - v_used - v_pending, 0),
             v_reset_at, v_bucket;
    return;
  end if;

  insert into private.dv_ai_assistant_reservations(
    user_id, plan_id, quota_bucket, quota_limit, status, expires_at
  ) values (
    p_user_id, p_plan_id, v_bucket, p_quota_limit, 'reserved', now() + interval '5 minutes'
  )
  returning id into reservation_id;

  return query
    select true, reservation_id, v_used + v_pending + 1,
           greatest(v_effective_limit - v_used - v_pending - 1, 0),
           v_reset_at, v_bucket;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.commit_dv_plan_ai_quota(p_user_id uuid, p_reservation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_reservation private.dv_ai_assistant_reservations%rowtype;
  v_usage_day date := (now() at time zone 'UTC')::date;
  v_reset_at timestamptz;
begin
  if p_user_id is null or p_reservation_id is null then
    raise exception 'Invalid AI quota commit arguments';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 20261204));

  select * into v_reservation
    from private.dv_ai_assistant_reservations r
   where r.id = p_reservation_id
     and r.user_id = p_user_id
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'reservation_not_found');
  end if;
  if v_reservation.status = 'committed' then
    return jsonb_build_object('ok', true, 'already_committed', true);
  end if;
  if v_reservation.status <> 'reserved' or v_reservation.expires_at <= now() then
    update private.dv_ai_assistant_reservations
       set status = 'released'
     where id = p_reservation_id;
    return jsonb_build_object('ok', false, 'reason', 'reservation_expired');
  end if;

  if v_reservation.quota_bucket = 'free_lifetime' then
    insert into private.dv_ai_assistant_lifetime_usage(user_id, free_used_count, updated_at)
    values(p_user_id, 1, now())
    on conflict(user_id) do update
      set free_used_count = private.dv_ai_assistant_lifetime_usage.free_used_count + 1,
          updated_at = now()
    where private.dv_ai_assistant_lifetime_usage.free_used_count < 2;
    if not found then
      raise exception 'Free lifetime AI quota was exhausted before commit';
    end if;
  elsif v_reservation.quota_bucket = 'solo_bonus' then
    update public.dv_user_entitlements e
       set ai_used_count = e.ai_used_count + 1,
           updated_at = now()
     where e.user_id = p_user_id
       and e.plan_id = 'solo_season'
       and e.status = 'active'
       and e.starts_at <= now()
       and e.expires_at > now()
       and e.ai_used_count < v_reservation.quota_limit;
    if not found then
      raise exception 'Solo AI bonus quota was exhausted before commit';
    end if;
  elsif v_reservation.quota_bucket = 'daily' then
    update public.dv_user_entitlements e
       set ai_used_count = e.ai_used_count + 1,
           ai_quota_limit = v_reservation.quota_limit,
           updated_at = now()
     where e.user_id = p_user_id
       and e.status = 'active'
       and e.starts_at <= now()
       and e.expires_at > now()
       and e.ai_reset_at > now()
       and (e.plan_id = v_reservation.plan_id or (
         e.plan_id is null and (
           (v_reservation.plan_id = 'legacy_photo_pass' and e.tier = 'photo_pass')
           or (v_reservation.plan_id = 'legacy_premium' and e.tier = 'premium')
           or (v_reservation.plan_id = 'legacy_winner_plus' and e.tier = 'winner_plus')
         )
       ))
       and e.ai_used_count < v_reservation.quota_limit;
    if not found then
      raise exception 'Daily AI quota was exhausted before commit';
    end if;
  elsif v_reservation.quota_bucket = 'admin_daily' then
    insert into private.dv_ai_assistant_usage(user_id, usage_day, request_count, updated_at)
    values(p_user_id, v_usage_day, 1, now())
    on conflict(user_id, usage_day) do update
      set request_count = private.dv_ai_assistant_usage.request_count + 1,
          updated_at = now()
    where private.dv_ai_assistant_usage.request_count < v_reservation.quota_limit;
    if not found then
      raise exception 'Admin AI quota was exhausted before commit';
    end if;
  else
    raise exception 'Unsupported AI quota reservation bucket';
  end if;

  update private.dv_ai_assistant_reservations
     set status = 'committed',
         committed_at = now()
   where id = p_reservation_id;

  return jsonb_build_object('ok', true);
end;
$function$
;
CREATE OR REPLACE FUNCTION private.release_dv_plan_ai_quota(p_user_id uuid, p_reservation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_updated integer := 0;
begin
  if p_user_id is null or p_reservation_id is null then
    raise exception 'Invalid AI quota release arguments';
  end if;

  update private.dv_ai_assistant_reservations
     set status = 'released'
   where id = p_reservation_id
     and user_id = p_user_id
     and status = 'reserved';
  get diagnostics v_updated = row_count;
  return jsonb_build_object('ok', true, 'released', v_updated = 1);
end;
$function$
;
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
  v_max_profiles := v_entitlement.max_profiles;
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

  if v_max_profiles <= 0 or (v_plan_id = 'solo_season' and v_used >= 1) or v_used >= v_max_profiles then
    return jsonb_build_object('ok',false,'code','SLOTS_LIMIT_REACHED','plan_id',v_plan_id,'max_profiles',v_max_profiles,'used_profiles_count',v_used);
  end if;

  v_slots := v_slots || jsonb_build_array(jsonb_build_object(
    'profile_slot_id',trim(p_profile_slot_id),
    'display_name',left(coalesce(trim(p_display_name),''),120),
    'role',v_role,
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

create or replace function public.reserve_dv_plan_ai_quota(
  p_user_id uuid,p_plan_id text,p_quota_type text,p_quota_limit integer,p_is_admin boolean default false
)
returns table(allowed boolean,reservation_id uuid,used integer,remaining integer,resets_at timestamptz,quota_bucket text)
language sql security invoker set search_path=''
as $function$ select * from private.reserve_dv_plan_ai_quota(p_user_id,p_plan_id,p_quota_type,p_quota_limit,p_is_admin); $function$;

create or replace function public.commit_dv_plan_ai_quota(p_user_id uuid,p_reservation_id uuid)
returns jsonb language sql security invoker set search_path=''
as $function$ select private.commit_dv_plan_ai_quota(p_user_id,p_reservation_id); $function$;

create or replace function public.release_dv_plan_ai_quota(p_user_id uuid,p_reservation_id uuid)
returns jsonb language sql security invoker set search_path=''
as $function$ select private.release_dv_plan_ai_quota(p_user_id,p_reservation_id); $function$;

create or replace function public.claim_dv_profile_slot(p_user_id uuid,p_profile_slot_id text,p_display_name text,p_role text)
returns jsonb language sql security invoker set search_path=''
as $function$ select private.claim_dv_profile_slot(p_user_id,p_profile_slot_id,p_display_name,p_role); $function$;

revoke all on function private.reserve_dv_plan_ai_quota(uuid,text,text,integer,boolean) from public,anon,authenticated;
revoke all on function private.commit_dv_plan_ai_quota(uuid,uuid) from public,anon,authenticated;
revoke all on function private.release_dv_plan_ai_quota(uuid,uuid) from public,anon,authenticated;
revoke all on function private.claim_dv_profile_slot(uuid,text,text,text) from public,anon,authenticated;
revoke all on function public.reserve_dv_plan_ai_quota(uuid,text,text,integer,boolean) from public,anon,authenticated;
revoke all on function public.commit_dv_plan_ai_quota(uuid,uuid) from public,anon,authenticated;
revoke all on function public.release_dv_plan_ai_quota(uuid,uuid) from public,anon,authenticated;
revoke all on function public.claim_dv_profile_slot(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.reserve_dv_plan_ai_quota(uuid,text,text,integer,boolean) to service_role;
grant execute on function public.commit_dv_plan_ai_quota(uuid,uuid) to service_role;
grant execute on function public.release_dv_plan_ai_quota(uuid,uuid) to service_role;
grant execute on function public.claim_dv_profile_slot(uuid,text,text,text) to service_role;
commit;