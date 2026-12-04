import fs from 'node:fs';
import assert from 'node:assert/strict';

const server = fs.readFileSync(new URL('../lib/admin-api-auth.js', import.meta.url), 'utf8');
const client = fs.readFileSync(new URL('../lib/admin-client-session.js', import.meta.url), 'utf8');
const provider = fs.readFileSync(new URL('../app/GlobalProvider.js', import.meta.url), 'utf8');
const analyticsRoute = fs.readFileSync(new URL('../app/api/admin/analytics/route.js', import.meta.url), 'utf8');
const subscriptionsRoute = fs.readFileSync(new URL('../app/api/admin/subscriptions/route.js', import.meta.url), 'utf8');
const refundRoute = fs.readFileSync(new URL('../app/api/telegram/stars/refund/route.js', import.meta.url), 'utf8');
const analyticsPage = fs.readFileSync(new URL('../app/admin/analytics/page.js', import.meta.url), 'utf8');
const refundsPage = fs.readFileSync(new URL('../app/admin/refunds/page.js', import.meta.url), 'utf8');

const checks = [
  ['global auth bootstrap reuses one Supabase session lookup', (provider.match(/supabase\.auth\.getSession\(\)/g) || []).length === 1 && provider.includes('await sessionPromise')],
  ['server verifies user JWT with publishable key', server.includes('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY') && server.includes('auth.getUser(token)')],
  ['server uses same is_dv_admin RPC as Admin Panel', server.includes("rpc('is_dv_admin')")],
  ['server creates service client only after admin role is confirmed', server.indexOf('rpc(\'is_dv_admin\')') < server.indexOf('createSupabaseAdmin()')],
  ['analytics route uses shared admin guard', analyticsRoute.includes('requireAdminRequest')],
  ['subscriptions route uses shared admin guard', subscriptionsRoute.includes('requireAdminRequest')],
  ['refund route uses shared admin guard', refundRoute.includes('requireAdminRequest')],
  ['client refreshes expiring Supabase sessions', client.includes('refreshSession()')],
  ['client can re-authenticate from Telegram initData', client.includes('signInWithTelegram(supabase)')],
  ['authorized fetch retries once after 401', client.includes('response.status === 401')],
  ['analytics UI uses fresh session helper', analyticsPage.includes('fetchAdminWithSession')],
  ['refund UI uses fresh session helper', refundsPage.includes('fetchAdminWithSession')],
  ['refund actions also use a fresh session helper', refundsPage.includes("isRefund ? '/api/telegram/stars/refund' : '/api/admin/subscriptions'")],
  ['refund page does not call getSession from auth state callback', !refundsPage.includes('onAuthStateChange(() => loadData())')],
];
for (const [name, pass] of checks) {
  assert.equal(pass, true, name);
  console.log(`PASS ${name}`);
}
console.log(`All ${checks.length} admin-auth repair checks passed.`);
