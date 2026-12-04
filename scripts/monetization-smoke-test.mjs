import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deriveDvAccess, getPurchaseConflictTiers } from '../lib/access-control.mjs';

const read = path => readFileSync(resolve(path), 'utf8');
const now = Date.parse('2026-11-30T12:00:00.000Z');
const photoPass = [{ tier: 'photo_pass', starts_at: '2026-11-29T00:00:00.000Z', expires_at: '2026-12-06T00:00:00.000Z' }];
const premium = [{ tier: 'premium', starts_at: '2026-11-29T00:00:00.000Z', expires_at: '2026-12-29T00:00:00.000Z' }];
const winner = [{ tier: 'winner_plus', starts_at: '2026-11-29T00:00:00.000Z', expires_at: '2026-12-29T00:00:00.000Z' }];

assert.deepEqual(deriveDvAccess(photoPass, false, now), { isAdmin: false, photoPass: true, premium: false, winnerPlus: false });
assert.deepEqual(deriveDvAccess(premium, false, now), { isAdmin: false, photoPass: true, premium: true, winnerPlus: false });
assert.deepEqual(deriveDvAccess(winner, false, now), { isAdmin: false, photoPass: true, premium: true, winnerPlus: true });
assert.deepEqual(deriveDvAccess([], true, now), { isAdmin: true, photoPass: true, premium: true, winnerPlus: true });
assert.deepEqual(getPurchaseConflictTiers('photo_pass'), ['photo_pass', 'premium', 'winner_plus']);
assert.deepEqual(getPurchaseConflictTiers('premium'), ['premium', 'winner_plus']);
assert.deepEqual(getPurchaseConflictTiers('winner_plus'), ['winner_plus']);

const premiumSetup = read('supabase/PREMIUM_STARS.sql');
const migration = read('supabase/migrations/20261130162206_three_tier_monetization_and_ai_quota.sql');
const accessSql = read('supabase/ACCESS_CONTROL.sql');
const refundSql = read('supabase/REFUND_CENTER.sql');
const photoPage = read('app/photo/page.js');
const aiRoute = read('app/api/ai-assistant/route.js');
const assistantPanel = read('app/components/DvAssistantPanel.js');
const quickPurchase = read('app/components/QuickPurchasePanel.js');
const invoiceRoute = read('app/api/telegram/stars/invoice/route.js');
const webhookRoute = read('app/api/telegram/stars/webhook/route.js');
const eligibilityPage = read('app/eligibility/page.js');
const premiumPage = read('app/premium/page.js');
const globalProvider = read('app/GlobalProvider.js');
const paywallHost = read('app/components/PaywallSheetHost.js');
const paywallCss = read('app/components/paywall-sheet.css');
const monetizationCss = read('app/monetization-native.css');


for (const key of ['photo_pass_7d', 'premium_30d', 'winner_plus_30d']) {
  assert.ok(premiumSetup.includes(key), 'bootstrap catalog includes ' + key);
  assert.ok(migration.includes(key), 'migration catalog includes ' + key);
}
assert.match(premiumSetup, /'photo_pass', 129, 7/);
assert.match(premiumSetup, /'premium', 399, 30/);
assert.match(premiumSetup, /'winner_plus', 1199, 30/);
assert.match(migration, /'photo_pass',\s*129,\s*7/);
assert.match(migration, /'premium',\s*399,\s*30/);
assert.match(migration, /'winner_plus',\s*1199,\s*30/);
assert.match(migration, /alter table public\.dv_payment_orders/);
assert.match(migration, /alter table public\.dv_user_entitlements/);
assert.match(migration, /alter table public\.dv_admin_subscription_actions/);
assert.match(migration, /revoke all on function public\.complete_dv_stars_order/);
assert.match(migration, /grant execute on function public\.complete_dv_stars_order.*to service_role/s);
assert.match(migration, /revoke all on function private\.consume_dv_ai_assistant_quota/);
assert.match(migration, /grant execute on function private\.consume_dv_ai_assistant_quota.*to service_role/s);
assert.match(migration, /p_daily_limit integer default 2/);
assert.match(migration, /set expires_at = v_new_expiry/);
assert.match(accessSql, /p_required_tier = 'photo_pass'/);
assert.match(refundSql, /tier in \('photo_pass', 'premium', 'winner_plus'\)/);

assert.match(photoPage, /sourceTechnicalIssues:[\s\S]*technicalIssues: \[\]/);
assert.match(photoPage, /const reportVisual = finalAuditAvailable[\s\S]*const issueChecks = reportChecks/,
  'family visual findings drive the participant result without treating source-file metadata as an output failure');
assert.match(photoPage, /const reportChecks = Array\.isArray\(reportVisual\.checks\)/);
assert.match(photoPage, /const issueChecks = reportChecks\.filter/);
assert.match(photoPage, /item\.finalTechnicalReport\.checks \|\| \[\]/,
  'family output validation is based on the prepared JPEG, not duplicated source findings');
assert.match(photoPage, /photo-family-full-report[\s\S]*item\.finalTechnicalReport\.checks \|\| \[\]/,
  'technical file findings are shown only inside the unified collapsed AI report');
assert.match(photoPage, /if \(!hasPremiumAccess \|\| photoBatchRunRef\.current \|\| familyExportBusy\) return/);
assert.match(photoPage, /if \(!hasPhotoPassAccess && !purchaseConfirmed\)/);
assert.match(photoPage, /downloadDvPhoto\(\{ blobOverride: preparedBlob, purchaseConfirmed: true \}\)/);
assert.match(photoPage, /Подготовить файл для DV/);
assert.match(photoPage, /Техническая и визуальная проверка остаётся бесплатной|photo-result-overview/);
assert.match(photoPage, /photo_pass_7d/);
assert.match(photoPage, /photo-batch-card/);
assert.match(photoPage, /hasPremiumAccess \?/);
assert.match(photoPage, /photoAutomatedPassedChecks\.map/);
assert.match(photoPage, /photoAnalysisInsights\.actions\.map/);
assert.doesNotMatch(photoPage, /photoVisualReport\.checks\.(?:map|filter)/,
  'the single-photo report avoids duplicating the automated checklist');
assert.match(photoPage, /photoAnalysisInsights/);
assert.match(photoPage, /inspectBrowserPhotoFile/);
assert.match(photoPage, /getPhotoFileAssessment/);
assert.match(photoPage, /PHOTO_MANUAL_CHECKS as PHOTO_SELF_CHECKS/);
assert.doesNotMatch(photoPage, /Ручная сверка итогового файла/,
  'single-photo manual review stays on the preview stage and is not duplicated after JPEG preparation');
assert.doesNotMatch(photoPage, /canDownloadPhotoExport\(\{ audit: photoExportAudit/,
  'single-photo JPEG download is not blocked by the removed second checklist');
assert.match(photoPage, /photo-export-result-card/,
  'the final single-photo result uses the compact prepared JPEG card');
assert.match(photoPage, /photoBatchCancelRef\.current = true/);
assert.match(photoPage, /async function replaceFamilyPhoto\(index,file\)[\s\S]{0,350}inspectBrowserPhotoFile\(file/);
assert.doesNotMatch(photoPage, /canDownloadPhotoExport\(\{ audit: photoExportAudit/,
  'single-photo export does not use the removed manual-check download gate');
assert.doesNotMatch(photoPage, /hasJpegName|nameLooksJpeg/);

assert.match(aiRoute, /getAiQuotaConfig/);
assert.match(aiRoute, /const quotaDisplayLimit = quotaType === 'lifetime_bonus' \? quotaLimit \+ 2 : quotaLimit/);
assert.match(aiRoute, /reserve_dv_plan_ai_quota/);
assert.match(aiRoute, /commit_dv_plan_ai_quota/);
assert.match(aiRoute, /release_dv_plan_ai_quota/);
assert.match(aiRoute, /upgradeRequired: quotaConfig\.planId === 'free' \|\| quotaConfig\.planId === 'solo_season'/);
assert.match(aiRoute, /accessTier/);
assert.match(aiRoute, /deriveDvAccess/);
assert.doesNotMatch(aiRoute, /const DAILY_LIMIT = 15/);
assert.match(assistantPanel, /planQuotaDefaults = \{ free: 2, solo_season: 7, family_season: 20, winner_60d: 30, agency_pack_25: 50 \}/);
assert.match(assistantPanel, /quotaUpgradeRequired/);
assert.match(assistantPanel, /Бесплатные вопросы закончились/);
assert.match(assistantPanel, /quotaBlocked/);
assert.match(assistantPanel, /premium_30d/);
assert.doesNotMatch(assistantPanel, /Осталось сегодня:/);

assert.match(quickPurchase, /buyPremiumProduct\(productKey\)/);
assert.match(quickPurchase, /telegramApp\.openInvoice/);
assert.match(quickPurchase, /termsAccepted: true/);
assert.match(quickPurchase, /\/terms/);
assert.match(quickPurchase, /\/privacy/);
assert.match(quickPurchase, /NEXT_PUBLIC_TELEGRAM_STARS_ENABLED/);
assert.match(invoiceRoute, /getPurchaseConflictTiers/);
assert.match(webhookRoute, /validate_dv_stars_precheckout/);
assert.match(globalProvider, /hasPhotoPassAccess: derivedAccess\.photoPass/);
assert.match(premiumPage, /hasPhotoPassAccess/);
assert.match(eligibilityPage, /eligibility-spouse-tip/);
assert.match(eligibilityPage, /handleNav\('photo'\)/);

assert.match(paywallHost, /import '\.\/paywall-sheet\.css'/,
  'the contextual paywall loads its styles with the lazy paywall component');
assert.match(paywallCss, /\.dv-paywall-overlay/);
assert.match(paywallCss, /\.dv-paywall-plan-card/);
assert.match(monetizationCss, /\.native-app-shell\.is-paywall-open \.mobile-nav/,
  'the mobile navigation hides immediately without waiting for the lazy paywall stylesheet');
assert.doesNotMatch(monetizationCss, /\.dv-paywall-overlay/,
  'paywall-only styles are not part of the initial global stylesheet');


console.log('All three-tier monetization, access, photo funnel, AI quota and contextual checkout tests passed.');
