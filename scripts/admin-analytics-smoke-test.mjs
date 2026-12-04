import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = relativePath => fs.readFileSync(path.join(root, relativePath), 'utf8');
const sql = read('supabase/ADMIN_ANALYTICS.sql');
const route = read('app/api/admin/analytics/route.js');
const auth = read('lib/admin-api-auth.js');
const page = read('app/admin/analytics/page.js');

const checks = [
  ['aggregates user profiles', /from public\\.user_profiles/i.test(sql)],
  ['aggregates Telegram-linked users', /from public\\.telegram_accounts/i.test(sql)],
  ['aggregates Star orders', /from public\\.dv_payment_orders/i.test(sql)],
  ['aggregates active entitlements', /from public\\.dv_user_entitlements/i.test(sql)],
  ['separates gross, refunded and net Stars', /gross_paid_stars/.test(sql) && /refunded_stars/.test(sql) && /net_stars/.test(sql)],
  ['tracks refund dates as negative daily payment events', /select refunded_at::date as event_day, -amount_stars::bigint as delta_stars/i.test(sql)],
  ['restricts analytics RPC to service role', /revoke all on function public\\.get_dv_admin_analytics\\(\\) from public, anon, authenticated/i.test(sql) && /grant execute on function public\\.get_dv_admin_analytics\\(\\) to service_role/i.test(sql)],
  ['route delegates to shared admin authorization', /requireAdminRequest\\(request\\)/.test(route) && /import \\{ requireAdminRequest, noStore \}/.test(route)],
  ['shared authorization requires a bearer session', /readBearerToken\\(request\\)/.test(auth) && /if \\(!token\\)/.test(auth)],
  ['shared authorization validates Supabase session', /userClient\\.auth\\.getUser\\(token\\)/.test(auth) && /if \\(authError \\|\\| !user\\?\\.id\\)/.test(auth)],
  ['shared authorization checks the administrator role', /userClient\\.rpc\\('is_dv_admin'\\)/.test(auth) && /if \\(isAdmin !== true\\)/.test(auth)],
  ['service client is created only after authorization', auth.indexOf('if (isAdmin !== true)') < auth.indexOf('admin = createSupabaseAdmin()')],
  ['route calls server-side aggregate RPC after authorization', /const auth = await requireAdminRequest\\(request\\);[\\s\\S]*auth\\.admin\\.rpc\\('get_dv_admin_analytics'\\)/.test(route)],
  ['displays revenue and subscriptions', /Чистые полученные Stars/.test(page) && /Активные Premium-доступы/.test(page)],
];

for (const [label, passed] of checks) {
  assert.equal(passed, true, `FAIL ${label}`);
  process.stdout.write(`PASS ${label}\\n`);
}
process.stdout.write(`All ${checks.length} admin analytics checks passed.\\n`);
