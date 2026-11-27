-- DV Navigator Eligibility Checker migration
-- Run once in Supabase SQL Editor for the existing dv-navigator-v2 project.
-- Does not modify or delete existing profiles, Telegram accounts, news, or DV status data.

create extension if not exists pgcrypto;

-- One row per DV cycle. excluded_country_codes contains the complete list of countries
-- whose natives are not eligible for that exact cycle. Do not set is_verified=true
-- until the entire list has been checked against the official instructions for that cycle.
create table if not exists public.dv_cycle_country_lists (
  cycle text primary key,
  excluded_country_codes text[] not null default '{}',
  is_verified boolean not null default false,
  source_url text,
  notes text,
  last_verified_at timestamptz,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.dv_cycle_country_lists enable row level security;
drop policy if exists "Public read cycle country lists" on public.dv_cycle_country_lists;
create policy "Public read cycle country lists"
  on public.dv_cycle_country_lists for select to anon, authenticated
  using (true);
drop policy if exists "Admins manage cycle country lists" on public.dv_cycle_country_lists;
drop policy if exists "Admins insert cycle country lists" on public.dv_cycle_country_lists;
drop policy if exists "Admins update cycle country lists" on public.dv_cycle_country_lists;
drop policy if exists "Admins delete cycle country lists" on public.dv_cycle_country_lists;
create policy "Admins insert cycle country lists"
  on public.dv_cycle_country_lists for insert to authenticated
  with check (public.is_dv_admin());
create policy "Admins update cycle country lists"
  on public.dv_cycle_country_lists for update to authenticated
  using (public.is_dv_admin())
  with check (public.is_dv_admin());
create policy "Admins delete cycle country lists"
  on public.dv_cycle_country_lists for delete to authenticated
  using (public.is_dv_admin());
revoke all on public.dv_cycle_country_lists from public, anon, authenticated;
grant select on public.dv_cycle_country_lists to anon, authenticated;
grant insert, update, delete on public.dv_cycle_country_lists to authenticated;

-- Future/current cycles are deliberately UNVERIFIED until an administrator confirms
-- their exact official excluded-country list. No country is automatically marked eligible.
insert into public.dv_cycle_country_lists (cycle, excluded_country_codes, is_verified, source_url, notes)
values
  ('DV-2027', '{}', false,
   'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-instructions.html',
   'Awaiting full cycle-specific official country list verification.'),
  ('DV-2028', '{}', false,
   'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-instructions.html',
   'Awaiting full cycle-specific official country list verification.')
on conflict (cycle) do nothing;

-- Private history of assessments. Only the signed-in user can read/insert/delete their own rows.
create table if not exists public.user_eligibility_checks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  cycle text not null,
  answers jsonb not null,
  overall_status text not null check (overall_status in ('pass', 'review', 'fail')),
  country_status text not null check (country_status in ('pass', 'review', 'fail')),
  qualification_status text not null check (qualification_status in ('pass', 'review', 'fail')),
  result jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists user_eligibility_checks_user_created_idx
  on public.user_eligibility_checks(user_id, created_at desc);

alter table public.user_eligibility_checks enable row level security;
drop policy if exists "Users read own eligibility checks" on public.user_eligibility_checks;
create policy "Users read own eligibility checks"
  on public.user_eligibility_checks for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "Users insert own eligibility checks" on public.user_eligibility_checks;
create policy "Users insert own eligibility checks"
  on public.user_eligibility_checks for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists "Users delete own eligibility checks" on public.user_eligibility_checks;
create policy "Users delete own eligibility checks"
  on public.user_eligibility_checks for delete to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.user_eligibility_checks from public, anon, authenticated;
grant select, insert, delete on public.user_eligibility_checks to authenticated;

comment on table public.dv_cycle_country_lists is
  'Cycle-specific complete list of excluded chargeability countries; is_verified must only be true after full official-source review.';
comment on column public.dv_cycle_country_lists.excluded_country_codes is
  'ISO 3166-1 alpha-2 codes for all excluded countries/areas for this exact DV cycle.';
comment on table public.user_eligibility_checks is
  'User-private records of preliminary DV eligibility assessments. Do not store passport scans or confirmation numbers.';
