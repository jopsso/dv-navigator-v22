-- DV Navigator: clean Supabase setup for a NEW project.
-- Safe to run once after creating the new Supabase project.
-- Do not run on the old project unless you intentionally want to migrate it.

create extension if not exists pgcrypto;
grant usage on schema public to anon, authenticated;

-- 1) User profiles
create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_dv_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_dv_user_created on auth.users;
create trigger on_dv_user_created
after insert on auth.users
for each row execute procedure public.handle_new_dv_user();

-- Internal trigger handler: never expose it as a PostgREST RPC.
revoke execute on function public.handle_new_dv_user() from public, anon, authenticated;

alter table public.user_profiles enable row level security;
drop policy if exists "Users read own profile" on public.user_profiles;
create policy "Users read own profile" on public.user_profiles
  for select to authenticated using ((select auth.uid()) = id);
drop policy if exists "Users insert own profile" on public.user_profiles;
create policy "Users insert own profile" on public.user_profiles
  for insert to authenticated with check ((select auth.uid()) = id);
drop policy if exists "Users update own profile" on public.user_profiles;
create policy "Users update own profile" on public.user_profiles
  for update to authenticated using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);
revoke all on public.user_profiles from public, anon, authenticated;
grant select, insert, update on public.user_profiles to authenticated;

-- 2) User checklist progress
create table if not exists public.user_checklist_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  cycle text not null,
  task_key text not null,
  is_done boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (user_id, cycle, task_key)
);
alter table public.user_checklist_items enable row level security;
drop policy if exists "Users manage own checklist" on public.user_checklist_items;
create policy "Users manage own checklist" on public.user_checklist_items
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
revoke all on public.user_checklist_items from public, anon, authenticated;
grant select, insert, update, delete on public.user_checklist_items to authenticated;

-- 3) Admin users: first admin is added manually using MAKE_ADMIN.sql
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create or replace function public.is_dv_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $
  select exists (
    select 1 from public.admin_users a where a.user_id = auth.uid()
  );
$$;
revoke all on function public.is_dv_admin() from public, anon, authenticated;
grant execute on function public.is_dv_admin() to authenticated;

alter table public.admin_users enable row level security;
drop policy if exists "Admins can read own admin membership" on public.admin_users;
create policy "Admins can read own admin membership" on public.admin_users
  for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.admin_users from public, anon, authenticated;
grant select on public.admin_users to authenticated;

-- 4) News
create table if not exists public.news_articles (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null default 'Официальные изменения',
  summary text not null default '',
  body text not null default '',
  cycle text,
  source_name text,
  source_url text,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  published_at timestamptz,
  last_verified_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.news_articles enable row level security;
drop policy if exists "Public read published news" on public.news_articles;
drop policy if exists "Anonymous read published news" on public.news_articles;
drop policy if exists "Authenticated read published news and admin drafts" on public.news_articles;
create policy "Anonymous read published news" on public.news_articles
  for select to anon
  using (status = 'published');
create policy "Authenticated read published news and admin drafts" on public.news_articles
  for select to authenticated
  using (status = 'published' or public.is_dv_admin());
drop policy if exists "Admins insert news" on public.news_articles;
create policy "Admins insert news" on public.news_articles
  for insert to authenticated with check (public.is_dv_admin());
drop policy if exists "Admins update news" on public.news_articles;
create policy "Admins update news" on public.news_articles
  for update to authenticated using (public.is_dv_admin()) with check (public.is_dv_admin());
drop policy if exists "Admins delete news" on public.news_articles;
create policy "Admins delete news" on public.news_articles
  for delete to authenticated using (public.is_dv_admin());
revoke all on public.news_articles from public, anon, authenticated;
grant select on public.news_articles to anon, authenticated;
grant insert, update, delete on public.news_articles to authenticated;
create index if not exists news_articles_publication_idx on public.news_articles(status, published_at desc);

-- 5) DV cycle status
create table if not exists public.dv_programs (
  id uuid primary key default gen_random_uuid(),
  cycle text not null unique,
  status text not null default 'unknown',
  status_label text not null default 'Требует официального подтверждения',
  summary text not null default '',
  official_url text,
  is_published boolean not null default false,
  last_verified_at timestamptz,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.dv_programs enable row level security;
drop policy if exists "Public read published DV status" on public.dv_programs;
drop policy if exists "Anonymous read published DV status" on public.dv_programs;
drop policy if exists "Authenticated read published DV status and admin drafts" on public.dv_programs;
create policy "Anonymous read published DV status" on public.dv_programs
  for select to anon
  using (is_published);
create policy "Authenticated read published DV status and admin drafts" on public.dv_programs
  for select to authenticated
  using (is_published or public.is_dv_admin());
drop policy if exists "Admins insert DV status" on public.dv_programs;
create policy "Admins insert DV status" on public.dv_programs
  for insert to authenticated with check (public.is_dv_admin());
drop policy if exists "Admins update DV status" on public.dv_programs;
create policy "Admins update DV status" on public.dv_programs
  for update to authenticated using (public.is_dv_admin()) with check (public.is_dv_admin());
drop policy if exists "Admins delete DV status" on public.dv_programs;
create policy "Admins delete DV status" on public.dv_programs
  for delete to authenticated using (public.is_dv_admin());
revoke all on public.dv_programs from public, anon, authenticated;
grant select on public.dv_programs to anon, authenticated;
grant insert, update, delete on public.dv_programs to authenticated;
create index if not exists dv_programs_publication_idx on public.dv_programs(is_published, cycle);

-- Initial cycle placeholders. Keep unpublished until verified from official sources.
insert into public.dv_programs (cycle, status, status_label, summary, official_url, is_published)
values
  ('DV-2027', 'unknown', 'Требует официального подтверждения', 'Ожидает проверки актуального сообщения Госдепартамента.', 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry.html', false),
  ('DV-2028', 'unknown', 'Требует официального подтверждения', 'Ожидает проверки актуального сообщения Госдепартамента.', 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry.html', false)
on conflict (cycle) do nothing;
