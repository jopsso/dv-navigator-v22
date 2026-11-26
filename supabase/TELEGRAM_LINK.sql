-- Run once in the NEW dv-navigator-v2 Supabase project.
-- Telegram identity is written only by the server after validating Telegram initData.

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
  on public.telegram_accounts
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create index if not exists telegram_accounts_linked_at_idx
  on public.telegram_accounts(linked_at desc);
