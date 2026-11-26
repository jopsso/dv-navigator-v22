-- 1) Replace YOUR_TELEGRAM_ID with the numeric Telegram ID shown in
-- the Admin Panel after the first successful login through @DVNavigatorAppBot.
-- 2) Run this once in Supabase -> SQL Editor.

insert into public.admin_users (user_id)
select ta.user_id
from public.telegram_accounts ta
where ta.telegram_id = 'YOUR_TELEGRAM_ID'
on conflict (user_id) do nothing;

-- Verify that the Telegram account received admin access:
select ta.telegram_id, ta.username, ta.first_name, au.created_at
from public.admin_users au
join public.telegram_accounts ta on ta.user_id = au.user_id
where ta.telegram_id = 'YOUR_TELEGRAM_ID';
