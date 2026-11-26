-- Idempotent setup for Telegram-first login.
-- Run once in Supabase SQL Editor. This table is written by the server only.
create table if not exists public.telegram_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  telegram_id text not null unique,
  username text,
  first_name text not null,
  last_name text,
  language_code text,
  linked_at timestamptz not null default now()
);

alter table public.telegram_accounts enable row level security;
revoke all on public.telegram_accounts from public, anon, authenticated;
grant select on public.telegram_accounts to authenticated;
grant all on public.telegram_accounts to service_role;

drop policy if exists "Users read own Telegram link" on public.telegram_accounts;
create policy "Users read own Telegram link"
  on public.telegram_accounts for select to authenticated
  using ((select auth.uid()) = user_id);
