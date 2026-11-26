-- Run this only AFTER the first admin has signed into the new app once.
-- Replace the email below with the exact email used for the first login.
insert into public.admin_users (user_id)
select id from auth.users where lower(email) = lower('YOUR_EMAIL@example.com')
on conflict (user_id) do nothing;

-- Verify the account was added:
select u.email, a.created_at
from public.admin_users a
join auth.users u on u.id = a.user_id
where lower(u.email) = lower('YOUR_EMAIL@example.com');
