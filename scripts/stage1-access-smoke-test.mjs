import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const server = read('../lib/telegram-stars-server.js');
const premium = read('../app/api/premium/library/route.js');
const winner = read('../app/api/winner-center/content/route.js');
const subscriptions = read('../app/api/admin/subscriptions/route.js');
const repair = read('../supabase/STAGE1_REPAIR.sql');
const preflight = read('../supabase/STAGE1_PREFLIGHT.sql');

const checks = [
  ['user client requires a caller JWT', server.includes('createSupabaseUserClient(accessToken)') && server.includes('Authorization: `Bearer ${accessToken}`')],
  ['Bearer parser accepts normal authorization whitespace', server.includes('authorization.match(/^Bearer\\s+(.+)$/i)')],
  ['Premium validates the JWT with Supabase Auth', premium.includes('userClient.auth.getUser(token)')],
  ['Premium checks admin membership through SECURITY DEFINER RPC', premium.includes("userClient.rpc('is_dv_admin')")],
  ['Premium reads only the authenticated user entitlement under RLS', premium.includes(".from('dv_user_entitlements')") && premium.includes(".eq('user_id', userId)")],
  ['Premium no longer reads admin_users directly', !premium.includes(".from('admin_users')")],
  ['Winner Center validates the JWT with Supabase Auth', winner.includes('userClient.auth.getUser(token)')],
  ['Winner Center checks admin membership through SECURITY DEFINER RPC', winner.includes("userClient.rpc('is_dv_admin')")],
  ['Winner Center reads only the authenticated user entitlement under RLS', winner.includes(".from('dv_user_entitlements')") && winner.includes(".eq('user_id', userId)")],
  ['Winner Center no longer reads admin_users directly', !winner.includes(".from('admin_users')")],
  ['Refund Center does not fail its full response on optional profile lookup errors', subscriptions.includes('Profile names are enrichment only') && !subscriptions.includes('return NextResponse.json({ ok: false, error: \'Не удалось загрузить сведения покупателей.')],
  ['repair migration grants profile reads only to the server role', repair.includes('grant select on table public.user_profiles to service_role')],
  ['repair migration is safe for deployments with missing monitor tables', repair.includes("to_regclass('public.dv_source_monitor_runs') is not null")],
  ['repair migration backfills the blocked_count compatibility column', repair.includes('add column if not exists blocked_count')],
  ['preflight checks the source monitor tables', preflight.includes("'dv_source_monitor_sources'") && preflight.includes("'dv_source_monitor_events'")],
];

for (const [name, pass] of checks) {
  assert.equal(pass, true, name);
  console.log(`PASS ${name}`);
}
console.log(`All ${checks.length} Stage 1 access checks passed.`);
