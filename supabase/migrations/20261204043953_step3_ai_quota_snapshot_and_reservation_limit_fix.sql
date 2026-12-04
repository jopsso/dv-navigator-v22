begin;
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
CREATE OR REPLACE FUNCTION private.get_dv_plan_ai_quota_snapshot(p_user_id uuid, p_plan_id text, p_quota_type text, p_quota_limit integer, p_is_admin boolean DEFAULT false)
 RETURNS TABLE(quota_limit integer, used integer, remaining integer, package_remaining integer, resets_at timestamp with time zone, quota_type text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_free_used integer := 0;
  v_plan_used integer := 0;
  v_daily_used integer := 0;
  v_reset_at timestamptz;
begin
  if p_user_id is null or p_plan_id is null
     or p_quota_type not in ('lifetime','lifetime_bonus','daily')
     or p_quota_limit is null or p_quota_limit < 1 or p_quota_limit > 100 then
    raise exception 'Invalid AI quota snapshot arguments';
  end if;

  if p_is_admin then
    select coalesce(u.request_count,0)
      into v_daily_used
      from private.dv_ai_assistant_usage u
     where u.user_id=p_user_id and u.usage_day=(now() at time zone 'UTC')::date;
    v_reset_at := (((now() at time zone 'UTC')::date + 1)::timestamp at time zone 'UTC');
    return query select p_quota_limit,coalesce(v_daily_used,0),
      greatest(p_quota_limit-coalesce(v_daily_used,0),0),null::integer,v_reset_at,'daily'::text;
    return;
  end if;

  if p_quota_type='lifetime' then
    select coalesce(u.free_used_count,0)
      into v_free_used
      from private.dv_ai_assistant_lifetime_usage u
     where u.user_id=p_user_id;
    return query select 2,coalesce(v_free_used,0),greatest(2-coalesce(v_free_used,0),0),
      null::integer,null::timestamptz,'lifetime'::text;
    return;
  end if;

  if p_quota_type='lifetime_bonus' then
    select coalesce(u.free_used_count,0)
      into v_free_used
      from private.dv_ai_assistant_lifetime_usage u
     where u.user_id=p_user_id;

    select coalesce(e.ai_used_count,0)
      into v_plan_used
      from public.dv_user_entitlements e
     where e.user_id=p_user_id
       and e.plan_id='solo_season'
       and e.status='active'
       and e.starts_at<=now()
       and e.expires_at>now();

    return query select p_quota_limit,
      coalesce(v_free_used,0)+coalesce(v_plan_used,0),
      greatest(2-coalesce(v_free_used,0),0)+greatest(p_quota_limit-coalesce(v_plan_used,0),0),
      greatest(p_quota_limit-coalesce(v_plan_used,0),0),
      null::timestamptz,'lifetime_bonus'::text;
    return;
  end if;

  select coalesce(e.ai_used_count,0),e.ai_reset_at
    into v_daily_used,v_reset_at
    from public.dv_user_entitlements e
   where e.user_id=p_user_id
     and e.status='active'
     and e.starts_at<=now()
     and e.expires_at>now()
     and (
       e.plan_id=p_plan_id
       or (e.plan_id is null and (
         (p_plan_id='legacy_photo_pass' and e.tier='photo_pass')
         or (p_plan_id='legacy_premium' and e.tier='premium')
         or (p_plan_id='legacy_winner_plus' and e.tier='winner_plus')
       ))
     )
   order by e.expires_at desc
   limit 1;

  if v_reset_at is null or v_reset_at<=now() then
    v_daily_used:=0;
    v_reset_at:=now()+interval '24 hours';
  end if;

  return query select p_quota_limit,coalesce(v_daily_used,0),
    greatest(p_quota_limit-coalesce(v_daily_used,0),0),null::integer,v_reset_at,'daily'::text;
end;
$function$
;
create or replace function public.get_dv_plan_ai_quota_snapshot(
  p_user_id uuid,p_plan_id text,p_quota_type text,p_quota_limit integer,p_is_admin boolean default false
)
returns table(quota_limit integer,used integer,remaining integer,package_remaining integer,resets_at timestamptz,quota_type text)
language sql security invoker set search_path=''
as $function$ select * from private.get_dv_plan_ai_quota_snapshot(p_user_id,p_plan_id,p_quota_type,p_quota_limit,p_is_admin); $function$;
revoke all on function private.get_dv_plan_ai_quota_snapshot(uuid,text,text,integer,boolean) from public,anon,authenticated;
revoke all on function public.get_dv_plan_ai_quota_snapshot(uuid,text,text,integer,boolean) from public,anon,authenticated;
grant execute on function public.reserve_dv_plan_ai_quota(uuid,text,text,integer,boolean) to service_role;
grant execute on function public.get_dv_plan_ai_quota_snapshot(uuid,text,text,integer,boolean) to service_role;
commit;