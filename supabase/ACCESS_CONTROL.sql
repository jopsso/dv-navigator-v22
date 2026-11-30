-- DV Navigator paid feature access control
-- Run once in the EXISTING dv-navigator-v2 Supabase project.
-- Does not modify payment orders, product prices, refund records, or existing entitlements.

begin;

-- This SECURITY DEFINER helper reads only the signed-in user's entitlement and admin row.
-- The user ID is derived from auth.uid(); callers cannot ask about another account.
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
      when p_required_tier = 'photo_pass' then exists (
        select 1
        from public.dv_user_entitlements e
        where e.user_id = auth.uid()
          and e.tier in ('photo_pass', 'premium', 'winner_plus')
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
      else false
    end;
$$;

revoke all on function public.dv_has_current_access(text) from public, anon;
grant execute on function public.dv_has_current_access(text) to authenticated;

-- Remove any older permissive policies from the two Winner Center data tables.
do $$
declare
  policy_row record;
begin
  for policy_row in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('dv_winner_profiles', 'dv_winner_checklist_items')
  loop
    execute format('drop policy if exists %I on %I.%I', policy_row.policyname, policy_row.schemaname, policy_row.tablename);
  end loop;
end;
$$;

alter table public.dv_winner_profiles enable row level security;
alter table public.dv_winner_checklist_items enable row level security;

revoke all on public.dv_winner_profiles from anon, authenticated;
revoke all on public.dv_winner_checklist_items from anon, authenticated;
grant select, insert, update on public.dv_winner_profiles to authenticated;
grant select, insert, update, delete on public.dv_winner_checklist_items to authenticated;

create policy "Winner Plus users manage own Winner Center profile"
  on public.dv_winner_profiles
  for all
  to authenticated
  using (
    user_id = (select auth.uid())
    and public.dv_has_current_access('winner_plus')
  )
  with check (
    user_id = (select auth.uid())
    and public.dv_has_current_access('winner_plus')
  );

create policy "Winner Plus users manage own Winner Center checklist"
  on public.dv_winner_checklist_items
  for all
  to authenticated
  using (
    user_id = (select auth.uid())
    and public.dv_has_current_access('winner_plus')
  )
  with check (
    user_id = (select auth.uid())
    and public.dv_has_current_access('winner_plus')
  );

comment on function public.dv_has_current_access(text) is
  'Server-side DV Navigator entitlement check. Winner Plus includes Premium. Admin users are granted access. Expired/future entitlements do not grant access.';

commit;
