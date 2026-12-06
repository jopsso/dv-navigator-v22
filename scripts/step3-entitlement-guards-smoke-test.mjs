import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (file) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');
const checks = [];

function check(name, callback) {
  callback();
  checks.push(name);
}

const entitlements = read('app/api/me/entitlements/route.js');
check('entitlements query matches the composite primary key and detects admins without selecting a nonexistent id', () => {
  assert.equal(entitlements.includes(".select('id,plan_id,tier"), false);
  assert.ok(entitlements.includes(".select('user_id,plan_id,tier"));
  assert.ok(entitlements.includes("active.map((item) => item.tier === current?.tier"));
});
check('entitlements transitions expired records', () => {
  assert.match(entitlements, /status:\s*'expired'/);
  assert.match(entitlements, /\.lte\('expires_at', nowIso\)/);
});
check('entitlements resets daily AI quota after its reset timestamp', () => {
  assert.match(entitlements, /ai_used_count:\s*0/);
  assert.match(entitlements, /ai_reset_at:\s*nextResetAt/);
  assert.match(entitlements, /ai_reset_at\.is\.null,ai_reset_at\.lte\./);
});
check('entitlements returns the authoritative plan and guide matrix', () => {
  for (const field of ['plan_id:', 'plan_name:', 'expires_at:', 'can_export_photo:', 'max_profiles:', 'used_profiles_count:', 'ai_remaining:', 'ai_quota_limit:', 'ai_quota_type:', 'unlocked_guides:', 'has_winner_access:']) {
    assert.ok(entitlements.includes(field), 'Missing entitlement field: ' + field);
  }
  assert.match(entitlements, /get_dv_plan_ai_quota_snapshot/);
});

const ai = read('app/api/ai-assistant/route.js');
check('AI quota uses reservation, commit and release instead of pre-charge consumption', () => {
  assert.match(ai, /reserve_dv_plan_ai_quota/);
  assert.match(ai, /commit_dv_plan_ai_quota/);
  assert.match(ai, /release_dv_plan_ai_quota/);
  assert.doesNotMatch(ai, /consume_dv_plan_ai_quota/);
});
check('AI quota exhaustion uses the expected 402 application code', () => {
  assert.match(ai, /AI_QUOTA_EXCEEDED/);
  assert.match(ai, /status:\s*402/);
});

const claim = read('app/api/profiles/claim-slot/route.js');
check('photo profile slots are claimed through the secure server RPC', () => {
  assert.match(claim, /claim_dv_profile_slot/);
  assert.match(claim, /PHOTO_EXPORT_NOT_ALLOWED/);
  assert.match(claim, /SLOTS_LIMIT_REACHED/);
  assert.match(claim, /userClient\.rpc\('is_dv_admin'\)/);
  assert.match(claim, /admin_bypass: true/);
  assert.match(claim, /p_display_name: ''/);
  assert.doesNotMatch(claim, /body\?\.display_name|p_display_name: displayName/);
});

const guideCatalog = read('app/api/library/guides/route.js');
const guideDetail = read('app/api/library/guides/[slug]/route.js');
check('Library catalogue and detail endpoints use plan-aware access helpers', () => {
  assert.match(guideCatalog, /getGuideCatalogForPlan/);
  assert.match(guideDetail, /getGuideForPlan/);
});

const photo = read('app/components/PhotoCheckEngine.jsx');
const photoSheet = read('app/components/PhotoCheckSheet.jsx');
check('Photo Check uses the new one-time export entry while existing plan exports keep profile-slot claims', () => {
  assert.match(photo, /claimPhotoProfileSlot/);
  assert.match(photo, /\/api\/profiles\/claim-slot/);
  assert.match(photoSheet, /Photo Check/);
  assert.match(photo, /PhotoCheckSheet/);
  assert.match(photoSheet, /Разблокировать экспорт · 149 ⭐/);
  assert.match(photo, /if \(!skipProfileSlotClaim\)/);
  assert.match(photo, /selectedParticipantIndex/);
});
check('Agency photo batching scales to the current purchased profile capacity', () => {
  assert.match(photo, /maxPhotoBatchSize = isTelegramMiniApp && currentPlanId === 'agency_pack_25'/);
  assert.match(photo, /agencyEntitlement\?\.max_profiles/);
  assert.match(photo, /openAgencyPaywall/);
  assert.doesNotMatch(photo, /Докупить пакет 25 мест · 2 499 ⭐/, 'the removed Photo Workbench CTA is not rendered inside the new Photo Check engine');
});

const paywall = read('app/components/PaywallSheetHost.js');
check('Agency add-on is shown only after existing client capacity is consumed', () => {
  assert.match(paywall, /agencyUsedProfiles >= agencyMaxProfiles/);
  assert.match(paywall, /isAgencyAddon/);
  assert.match(paywall, /Дополнительный пакет 25 мест/);
});

const invoice = read('app/api/payments/create-invoice/route.js');
check('Agency add-on invoice requires zero available profiles', () => {
  assert.match(invoice, /get_dv_agency_profile_capacity/);
  assert.match(invoice, /agencyAddonPurchase/);
  assert.match(invoice, /available_profiles\) <= 0/);
});

const libraryReader = read('app/library/[guideId]/page.js');
check('TMA Library reader loads restricted guide details and renders unlock card', () => {
  assert.match(libraryReader, /\/api\/library\/guides\//);
  assert.match(libraryReader, /guide-reader-unlock-card/);
  assert.match(libraryReader, /trigger:\s*'library_lock'/);
});

const assistant = read('app/components/DvAssistantPanel.js');
check('AI chat reflects server quota state and handles 402 without losing web fallback', () => {
  assert.match(assistant, /response\.status === 402/);
  assert.match(assistant, /aiQuotaSnapshot/);
  assert.match(assistant, /updateAiQuotaSnapshot/);
});

const documents = read('app/components/DocumentsVault.js');
const documentVaultStorage = read('lib/document-vault.mjs');
check('Agency local client list and photo participant mapping support purchased add-on packs', () => {
  assert.match(documentVaultStorage, /family\.slice\(0, 99\)/);
  assert.match(documentVaultStorage, /participants\.slice\(0, 100\)/);
  assert.match(documents, /agencyProfileLimit = Math\.min\(100/);
  assert.match(documents, /maxAdditionalProfiles/);
});
check('passport privacy is explicit and post-selection checklist is paywalled in TMA', () => {
  assert.match(documents, /не запрашиваем номер и скан вашего паспорта/);
  assert.match(documents, /openWinnerPaywall/);
  assert.match(documents, /onPaid: \(\) => updateSelectionCheck/);
});

console.log('Step 3 entitlement guard smoke tests: ' + checks.length + '/' + checks.length + ' passed.');
for (const name of checks) console.log('✓ ' + name);
