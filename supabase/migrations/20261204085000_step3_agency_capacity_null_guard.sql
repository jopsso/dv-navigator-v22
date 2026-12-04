create or replace function private.get_dv_agency_profile_capacity(p_user_id uuid)
returns table (
  max_profiles integer,
  used_profiles_count integer,
  extra_packs integer,
  available_profiles integer,
  expires_at timestamptz
)
language sql
security definer
set search_path = ''
as $function$
  select
    coalesce(e.max_profiles,25) + coalesce(p.extra_packs,0) * 25 as max_profiles,
    coalesce(e.used_profiles_count,0) as used_profiles_count,
    coalesce(p.extra_packs,0) as extra_packs,
    greatest(coalesce(e.max_profiles,25) + coalesce(p.extra_packs,0)*25 - coalesce(e.used_profiles_count,0),0) as available_profiles,
    e.expires_at
  from public.dv_user_entitlements e
  left join lateral (
    select count(*)::integer as extra_packs
      from private.dv_agency_profile_packs ap
     where ap.user_id=e.user_id
       and ap.status='active'
       and ap.expires_at>now()
       and ap.expires_at=e.expires_at
  ) p on true
  where e.user_id=p_user_id
    and e.plan_id='agency_pack_25'
    and e.status='active'
    and e.starts_at<=now()
    and e.expires_at>now()
  order by e.expires_at desc
  limit 1;
$function$;
