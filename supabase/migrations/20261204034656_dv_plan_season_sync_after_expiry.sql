-- Allow entitlement reads after the season has ended; invoice creation remains closed by the API config guard.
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
  if p_season_end_at is null then
    raise exception 'Season end date must be configured';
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
     and exists (
       select 1 from public.dv_payment_orders o
       where o.id = e.last_order_id
         and o.status = 'paid'
         and o.paid_at is not null
     )
     and not exists (
       select 1
       from public.dv_admin_subscription_actions a
       join public.dv_payment_orders o on o.id = e.last_order_id
       where a.target_user_id = e.user_id
         and a.tier = e.tier
         and a.action = 'revoke'
         and a.created_at > o.paid_at
     )
     and (
       e.expires_at is distinct from p_season_end_at
       or e.status is distinct from case when p_season_end_at > now() then 'active' else 'expired' end
     );
  get diagnostics v_entitlements_updated = row_count;

  return jsonb_build_object(
    'ok', true,
    'season_end_at', p_season_end_at,
    'season_active', p_season_end_at > now(),
    'plans_updated', v_plans_updated,
    'entitlements_updated', v_entitlements_updated
  );
end;
$function$;
revoke all on function public.sync_dv_seasonal_entitlements(timestamptz) from public, anon, authenticated;
grant execute on function public.sync_dv_seasonal_entitlements(timestamptz) to service_role;
