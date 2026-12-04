import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  DV_PLANS,
  SEASON_END_DATE,
  getAiQuotaConfig,
  canPurchaseDvPlan,
  resolveEntitlementPlanId,
} from '../lib/dv-plans.mjs';
import { validateTelegramWebAppInitData } from '../lib/telegram-webapp-auth.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

assert.equal(SEASON_END_DATE, '2027-01-15T23:59:59Z');
assert.deepEqual(Object.keys(DV_PLANS), ['free','solo_season','family_season','winner_60d','agency_pack_25']);
assert.deepEqual(
  Object.values(DV_PLANS).map(plan => [plan.planId,plan.priceStars,plan.maxProfiles,plan.aiQuotaType,plan.aiQuotaLimit]),
  [
    ['free',0,0,'lifetime',2],
    ['solo_season',249,1,'lifetime_bonus',5],
    ['family_season',399,8,'daily',20],
    ['winner_60d',1499,8,'daily',30],
    ['agency_pack_25',2499,25,'daily',50],
  ],
);
assert.equal(DV_PLANS.family_season.oldPriceStars, 499);
assert.equal(DV_PLANS.winner_60d.durationDays, 60);
assert.equal(DV_PLANS.agency_pack_25.durationDays, 30);
assert.equal(DV_PLANS.solo_season.libraryAccess, 'pre_entry');
assert.equal(DV_PLANS.winner_60d.winnerCenterAccess, true);

const active = (planId, tier, expires = '2027-01-15T23:59:59Z') => ({
  plan_id: planId,
  tier,
  starts_at: '2026-12-01T00:00:00Z',
  expires_at: expires,
});
const now = Date.parse('2026-12-04T12:00:00Z');
assert.equal(canPurchaseDvPlan('solo_season', [], now), true);
assert.equal(canPurchaseDvPlan('family_season', [active('solo_season','photo_pass')], now), true);
assert.equal(canPurchaseDvPlan('winner_60d', [active('family_season','premium')], now), true);
assert.equal(canPurchaseDvPlan('agency_pack_25', [active('family_season','premium')], now), true);
assert.equal(canPurchaseDvPlan('family_season', [active('winner_60d','winner_plus')], now), false);
assert.equal(canPurchaseDvPlan('agency_pack_25', [active('winner_60d','winner_plus')], now), false);
assert.equal(canPurchaseDvPlan('winner_60d', [active('agency_pack_25','premium')], now), false);
assert.equal(canPurchaseDvPlan('solo_season', [active('family_season','premium')], now), false);
assert.equal(canPurchaseDvPlan('free', [], now), false);
assert.equal(canPurchaseDvPlan('family_season', [active('family_season','premium')], now), false);
assert.equal(canPurchaseDvPlan('family_season', [active('family_season','premium','2026-12-01T00:00:00Z')], now), true);

assert.deepEqual(getAiQuotaConfig([], now), {
  planId: 'free',
  quotaType: 'lifetime',
  quotaLimit: 2,
  entitlement: null,
});
assert.equal(getAiQuotaConfig([active('solo_season','photo_pass')],now).quotaType,'lifetime_bonus');
assert.equal(getAiQuotaConfig([active('solo_season','photo_pass')],now).quotaLimit,5);
assert.equal(getAiQuotaConfig([active('family_season','premium')],now).quotaLimit,20);
assert.equal(getAiQuotaConfig([active('winner_60d','winner_plus')],now).quotaLimit,30);
assert.equal(getAiQuotaConfig([active('agency_pack_25','premium')],now).quotaLimit,50);
assert.equal(getAiQuotaConfig([active(null,'winner_plus')],now).planId,'legacy_winner_plus');
assert.equal(getAiQuotaConfig([active(null,'winner_plus')],now).quotaLimit,20);
assert.equal(resolveEntitlementPlanId({plan_id:null,tier:'premium'}),'family_season');

const botToken = '123456789:TEST_BOT_TOKEN_FOR_UNIT_TESTS';
const tgUser = { id: 123456789, first_name: 'Test', username: 'test_user' };
const authDate = 1796385600;
const userValue = JSON.stringify(tgUser);
const params = new URLSearchParams({ auth_date: String(authDate), user: userValue, query_id: 'AAEAAAE' });
const checkString = [...params.entries()]
  .sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)
  .map(([key,value]) => key + '=' + value)
  .join('\n');
const secret = createHmac('sha256','WebAppData').update(botToken).digest();
const signature = createHmac('sha256',secret).update(checkString).digest('hex');
params.set('hash',signature);
const valid = validateTelegramWebAppInitData(params.toString(),botToken,authDate + 10);
assert.equal(valid.ok,true);
assert.equal(String(valid.user.id),String(tgUser.id));
assert.equal(validateTelegramWebAppInitData(params.toString() + '&auth_date=' + authDate,botToken,authDate + 10).ok,false);
assert.equal(validateTelegramWebAppInitData(params.toString(),botToken,authDate + 60*60*7).ok,false);
const tampered = new URLSearchParams(params);
tampered.set('user',JSON.stringify({ ...tgUser, id: 999 }));
assert.equal(validateTelegramWebAppInitData(tampered.toString(),botToken,authDate + 10).ok,false);

const invoiceRoute = read('app/api/payments/create-invoice/route.js');
const cancelRoute = read('app/api/payments/cancel-invoice/route.js');
const starsClient = read('lib/stars-payments-client.mjs');
const premiumPage = read('app/premium/page.js');
const quickPurchasePanel = read('app/components/QuickPurchasePanel.js');
const entitlementRoute = read('app/api/me/entitlements/route.js');
const webhook = read('app/api/telegram/stars/webhook/route.js');
const webhookAlias = read('app/api/telegram/webhook/route.js');
const globalProvider = read('app/GlobalProvider.js');
const assistantRoute = read('app/api/ai-assistant/route.js');
const migration = read('supabase/migrations/20261204033638_dv_plan_catalog_stars_entitlements.sql');
const seasonSyncGuardMigration = read('supabase/migrations/20261204033907_dv_plan_season_sync_guard.sql');
const seasonSyncAfterExpiryMigration = read('supabase/migrations/20261204034656_dv_plan_season_sync_after_expiry.sql');
const telegramAuthRoute = read('app/api/auth/telegram/route.js');
const paywallHost = read('app/components/PaywallSheetHost.js');
const nativeShell = read('app/components/NativeShell.js');
const photoPage = read('app/photo/page.js');
const assistantPanel = read('app/components/DvAssistantPanel.js');
const libraryPage = read('app/library/page.js');
const guideReaderPage = read('app/library/[guideId]/page.js');
const profilePage = read('app/profile/page.js');
const winnerPage = read('app/winner/page.js');
const preparationPage = read('app/preparation/page.js');
const documentsVault = read('app/components/DocumentsVault.js');

assert.match(invoiceRoute,/validateTelegramWebAppInitData/);
assert.match(invoiceRoute,/auth\.getUser\(accessToken\)/);
assert.match(invoiceRoute,/telegram_accounts/);
assert.match(invoiceRoute,/canPurchaseDvPlan/);
assert.match(invoiceRoute,/sync_dv_seasonal_entitlements/);
assert.match(invoiceRoute,/createInvoiceLink/);
assert.match(invoiceRoute,/currency: 'XTR'/);
assert.match(invoiceRoute,/provider_token: ''/);
assert.match(invoiceRoute,/status: 'pending'/);
assert.match(invoiceRoute,/termsAccepted/);
assert.match(entitlementRoute,/createSupabaseUserClient/);
assert.match(entitlementRoute,/is_dv_admin/);
assert.match(entitlementRoute,/sync_dv_seasonal_entitlements/);
assert.match(entitlementRoute,/no-store/);
assert.match(cancelRoute,/auth\.getUser\(token\)/);
assert.match(cancelRoute,/telegram_accounts/);
assert.match(cancelRoute,/\.eq\('status', 'pending'\)/);
assert.match(cancelRoute,/status: 'failed'/);
assert.match(starsClient,/\/api\/payments\/cancel-invoice/);
assert.match(premiumPage,/cancelPendingStarsOrder\(payload\.orderId/);
assert.match(quickPurchasePanel,/cancelPendingStarsOrder\(payload\.orderId/);
assert.match(webhook,/validate_dv_stars_precheckout/);
assert.match(webhook,/answerPreCheckoutQuery/);
assert.match(webhook,/complete_dv_stars_order/);
assert.match(webhook,/AbortSignal\.timeout\(3000\)/);
assert.match(webhook,/timeoutMs: 2500/);
assert.match(webhook,/telegram_payment_charge_id/);
assert.match(webhook,/if \(order\.telegram_id !== telegramId\)/, 'successful payment must match the Telegram account on the original order');
assert.match(webhook,/payment\.currency !== 'XTR' \|\| order\.currency !== 'XTR'/, 'successful payment must use Telegram Stars on both records');
assert.match(webhook,/Number\(payment\.total_amount\) !== Number\(order\.amount_stars\)/, 'successful payment amount must match the pending order');
assert.match(webhook,/p_telegram_payment_charge_id: payment\.telegram_payment_charge_id/, 'the Telegram charge ID is passed to the idempotent completion RPC');

assert.match(webhookAlias,/stars\/webhook\/route/);
assert.match(globalProvider,/fetch\('\/api\/me\/entitlements'/);
assert.match(assistantRoute,/getAiQuotaConfig/);
assert.match(assistantRoute,/reserve_dv_plan_ai_quota/);
assert.match(assistantRoute,/commit_dv_plan_ai_quota/);
assert.match(assistantRoute,/release_dv_plan_ai_quota/);
assert.doesNotMatch(assistantRoute,/consume_dv_plan_ai_quota/);
assert.match(telegramAuthRoute,/validateTelegramWebAppInitData/);
assert.match(globalProvider,/currentPlanId/);
assert.match(globalProvider,/openMainPaywall/);
assert.match(globalProvider,/openWinnerPaywall/);
assert.match(paywallHost,/MainPaywallSheet/);
assert.match(paywallHost,/AgencyPaywallSheet/);
assert.match(paywallHost,/WinnerPaywallSheet/);
assert.match(paywallHost,/\/api\/payments\/create-invoice/);
assert.match(paywallHost,/plan_id: planId/);
assert.match(paywallHost,/window\.Telegram\?\.WebApp/);
assert.match(paywallHost,/status !== 'paid'/);
assert.match(paywallHost,/status === 'cancelled' \|\| status === 'failed'/);
assert.match(paywallHost,/notificationOccurred\?\.\('success'\)/);
assert.match(paywallHost,/cancelPendingStarsOrder/);
assert.match(paywallHost,/family_season/);
assert.match(paywallHost,/solo_season/);
assert.match(paywallHost,/agency_pack_25/);
assert.match(paywallHost,/winner_60d/);
assert.doesNotMatch(paywallHost,/приоритетной обработкой/);
assert.match(paywallHost,/setPremiumTermsAccepted/);
assert.match(nativeShell,/PaywallSheetHost/);
assert.match(nativeShell,/is-paywall-open/);
assert.match(photoPage,/openMainPaywall/);
assert.match(photoPage,/purchaseConfirmed: true/);
assert.match(assistantPanel,/trigger: 'ai_limit'/);
assert.match(assistantPanel,/onPaid: \(\) => submitQuestion/);
assert.match(libraryPage,/trigger: 'library_lock'/);
assert.match(guideReaderPage,/trigger: 'library_lock'/);
assert.match(profilePage,/trigger: 'profile'/);
assert.match(winnerPage,/openWinnerPaywall/);
assert.match(preparationPage,/onPaid: \(\) => openTool\('\/winner\?tab=ds260'\)/);
assert.match(preparationPage,/onPaid: \(\) => openTool\('\/winner\?tab=interview'\)/);
assert.match(documentsVault,/isTelegramMiniApp &&/);
assert.match(documentsVault,/onPaid: \(\) => router\.push\('\/winner\?tab=ds260'\)/);

assert.match(migration,/create table if not exists public\.dv_plan_catalog/);
assert.match(migration,/plan_id text references public\.dv_plan_catalog/);
assert.match(migration,/add column if not exists max_profiles/);
assert.match(migration,/add column if not exists used_profiles_count/);
assert.match(migration,/add column if not exists ai_quota_type/);
assert.match(migration,/add column if not exists ai_reset_at/);
assert.match(migration,/create table if not exists private\.dv_ai_assistant_lifetime_usage/);
assert.match(migration,/create or replace function public\.consume_dv_plan_ai_quota/);
assert.match(migration,/create or replace function public\.validate_dv_stars_precheckout/);
assert.match(migration,/create or replace function public\.complete_dv_stars_order/);
assert.match(migration,/revoke all on function public\.complete_dv_stars_order.*from public, anon, authenticated/s);
assert.match(migration,/grant execute on function public\.complete_dv_stars_order.*to service_role/s);
assert.match(migration,/create or replace view public\.user_entitlements[\s\S]*security_invoker = true/);
assert.match(migration,/create or replace view public\.star_payments[\s\S]*security_invoker = true/);
assert.match(migration,/enable row level security/);
assert.match(migration,/pre_checkout_at/);
assert.match(migration,/telegram_payment_charge_id/);
assert.match(seasonSyncGuardMigration,/o\.status = 'paid'/);
assert.match(seasonSyncGuardMigration,/a\.action = 'revoke'/);
assert.match(seasonSyncGuardMigration,/a\.created_at > o\.paid_at/);
assert.match(seasonSyncAfterExpiryMigration,/if p_season_end_at is null then/);
assert.doesNotMatch(seasonSyncAfterExpiryMigration,/p_season_end_at <= now\(\)/);
assert.match(seasonSyncAfterExpiryMigration,/season_active/);

console.log('Five-plan catalog, Telegram initData verification, Stars invoice and webhook, access refresh and plan-specific AI quota tests passed.');
