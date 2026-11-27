import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const sql = fs.readFileSync(path.join(root, 'supabase/ADMIN_ANALYTICS.sql'), 'utf8');
const route = fs.readFileSync(path.join(root, 'app/api/admin/analytics/route.js'), 'utf8');
const page = fs.readFileSync(path.join(root, 'app/admin/analytics/page.js'), 'utf8');

const checks = [
  ['aggregates user profiles', /from public\.user_profiles/i.test(sql)],
  ['aggregates Telegram-linked users', /from public\.telegram_accounts/i.test(sql)],
  ['aggregates Star orders', /from public\.dv_payment_orders/i.test(sql)],
  ['aggregates active entitlements', /from public\.dv_user_entitlements/i.test(sql)],
  ['separates gross, refunded and net Stars', /gross_paid_stars/.test(sql) && /refunded_stars/.test(sql) && /net_stars/.test(sql)],
  ['tracks refund dates as negative daily payment events', /select refunded_at::date as event_day, -amount_stars::bigint as delta_stars/i.test(sql)],
  ['restricts analytics RPC to service role', /revoke all on function public\.get_dv_admin_analytics\(\) from public, anon, authenticated/i.test(sql) && /grant execute on function public\.get_dv_admin_analytics\(\) to service_role/i.test(sql)],
  ['requires bearer session', /readBearerToken\(request\)/.test(route)],
  ['verifies authenticated Supabase user', /admin\.auth\.getUser\(token\)/.test(route)],
  ['checks admin_users membership', /from\('admin_users'\)/.test(route)],
  ['calls server-side aggregate RPC', /rpc\('get_dv_admin_analytics'\)/.test(route)],
  ['displays revenue and subscriptions', /Чистые полученные Stars/.test(page) && /Активные Premium-доступы/.test(page)],
];

for (const [label, passed] of checks) {
  assert.equal(passed, true, `FAIL ${label}`);
  process.stdout.write(`PASS ${label}\n`);
}
process.stdout.write(`All ${checks.length} admin analytics checks passed.\n`);
