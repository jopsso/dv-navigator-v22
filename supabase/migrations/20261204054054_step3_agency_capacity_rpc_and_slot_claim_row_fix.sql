begin;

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
    e.max_profiles + coalesce(p.extra_packs,0) * 25 as max_profiles,
    e.used_profiles_count,
    coalesce(p.extra_packs,0) as extra_packs,
    greatest(e.max_profiles + coalesce(p.extra_packs,0)*25 - e.used_profiles_count,0) as available_profiles,
    e.expires_at
  from public.dv_user_entitlements e
  left join lateral (
    select count(*)::integer as extra_packs
      from private.dv_agency_profile_packs ap
     where ap.user_id=e.user_id
       and ap.status='active'
       and ap.expires_at > now()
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

create or replace function public.get_dv_agency_profile_capacity(p_user_id uuid)
returns table (max_profiles integer,used_profiles_count integer,extra_packs integer,available_profiles integer,expires_at timestamptz)
language sql
security invoker
set search_path = ''
as $function$
  select * from private.get_dv_agency_profile_capacity(p_user_id);
$function$;

revoke all on function private.get_dv_agency_profile_capacity(uuid) from public,anon,authenticated;
revoke all on function public.get_dv_agency_profile_capacity(uuid) from public,anon,authenticated;
grant execute on function private.get_dv_agency_profile_capacity(uuid) to service_role;
grant execute on function public.get_dv_agency_profile_capacity(uuid) to service_role;

create or replace function private.claim_dv_profile_slot(
  p_user_id uuid,
  p_profile_slot_id text,
  p_display_name text,
  p_role text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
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
  if p_user_id is null or p_profile_slot_id is null
     or length(trim(p_profile_slot_id)) < 1 or length(trim(p_profile_slot_id)) > 128 then
    raise exception 'Invalid profile slot arguments';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 20261205));

  select e.* into v_entitlement
    from public.dv_user_entitlements e
    left join public.dv_plan_catalog p on p.plan_id=e.plan_id
   where e.user_id=p_user_id and e.status='active'
     and e.starts_at<=now() and e.expires_at>now()
   order by coalesce(p.purchase_rank,
     case e.tier when 'photo_pass' then 10 when 'premium' then 20 when 'winner_plus' then 30 else 0 end) desc
   limit 1 for update of e;

  if not found then
    return jsonb_build_object('ok',false,'code','PHOTO_EXPORT_NOT_ALLOWED','plan_id','free','max_profiles',0,'used_profiles_count',0);
  end if;

  v_plan_id := coalesce(v_entitlement.plan_id,
    case v_entitlement.tier when 'photo_pass' then 'solo_season' when 'premium' then 'family_season' when 'winner_plus' then 'winner_60d' end,
    'free');
  v_max_profiles := coalesce(v_entitlement.max_profiles,0)
    + case when v_plan_id='agency_pack_25' then (
        select count(*)::integer*25 from private.dv_agency_profile_packs ap
         where ap.user_id=p_user_id and ap.status='active'
           and ap.expires_at>now() and ap.expires_at=v_entitlement.expires_at
      ) else 0 end;
  if v_max_profiles<=0 then
    v_max_profiles := case v_plan_id
      when 'solo_season' then 1 when 'family_season' then 8
      when 'winner_60d' then 8 when 'agency_pack_25' then 25 else 0 end;
  end if;

  if v_plan_id='solo_season' and v_role<>'applicant' then
    return jsonb_build_object('ok',false,'code','SLOTS_LIMIT_REACHED','plan_id',v_plan_id,'max_profiles',1,'used_profiles_count',greatest(v_entitlement.used_profiles_count,1));
  elsif v_plan_id='agency_pack_25' then
    v_role := 'client';
  elsif v_role not in ('applicant','spouse','child') then
    return jsonb_build_object('ok',false,'code','INVALID_PROFILE_ROLE','plan_id',v_plan_id);
  end if;

  v_slots := coalesce(v_entitlement.profile_slots,'[]'::jsonb);
  v_used := greatest(coalesce(v_entitlement.used_profiles_count,0),jsonb_array_length(v_slots));

  select value into v_slot from jsonb_array_elements(v_slots) as slot(value)
   where value->>'profile_slot_id'=trim(p_profile_slot_id) limit 1;
  if v_slot is not null then
    return jsonb_build_object('ok',true,'already_claimed',true,'plan_id',v_plan_id,
      'profile_slot_id',trim(p_profile_slot_id),'max_profiles',v_max_profiles,'used_profiles_count',v_used);
  end if;

  if v_plan_id='agency_pack_25' and v_used>=coalesce(v_entitlement.max_profiles,25) then
    select ap.id into v_agency_pack_id from private.dv_agency_profile_packs ap
     where ap.user_id=p_user_id and ap.status='active'
       and ap.expires_at>now() and ap.expires_at=v_entitlement.expires_at
       and ap.profiles_used_count<25
     order by ap.created_at asc limit 1 for update;
    if not found then
      return jsonb_build_object('ok',false,'code','SLOTS_LIMIT_REACHED','plan_id',v_plan_id,
        'max_profiles',v_max_profiles,'used_profiles_count',v_used);
    end if;
    update private.dv_agency_profile_packs
       set profiles_used_count=profiles_used_count+1,updated_at=now()
     where id=v_agency_pack_id;
  end if;

  if v_max_profiles<=0 or (v_plan_id='solo_season' and v_used>=1) or v_used>=v_max_profiles then
    return jsonb_build_object('ok',false,'code','SLOTS_LIMIT_REACHED','plan_id',v_plan_id,
      'max_profiles',v_max_profiles,'used_profiles_count',v_used);
  end if;

  v_slots := v_slots || jsonb_build_array(jsonb_build_object(
    'profile_slot_id',trim(p_profile_slot_id),
    'display_name',left(coalesce(trim(p_display_name),''),120),
    'role',v_role,
    'agency_pack_id',v_agency_pack_id,
    'claimed_at',now()
  ));

  update public.dv_user_entitlements
     set profile_slots=v_slots,used_profiles_count=v_used+1,updated_at=now()
   where id=v_entitlement.id and user_id=p_user_id;

  return jsonb_build_object('ok',true,'plan_id',v_plan_id,'profile_slot_id',trim(p_profile_slot_id),
    'max_profiles',v_max_profiles,'used_profiles_count',v_used+1);
end;
$function$;

revoke all on function private.claim_dv_profile_slot(uuid,text,text,text) from public,anon,authenticated;
grant execute on function private.claim_dv_profile_slot(uuid,text,text,text) to service_role;

commit;
