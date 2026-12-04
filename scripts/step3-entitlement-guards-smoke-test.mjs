import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = path => readFileSync(resolve(path), 'utf8');
const api = read('app/api/me/entitlements/route.js');
const ai = read('app/api/ai-assistant/route.js');
const aiAlias = read('app/api/ai/chat/route.js');
const claim = read('app/api/profiles/claim-slot/route.js');
const slotRpc = read('supabase/migrations/20261204043826_step3_entitlement_limits_and_quota_reservations.sql');
const snapshotRpc = read('supabase/migrations/20261204043953_step3_ai_quota_snapshot_and_reservation_limit_fix.sql');
const privateGrants = read('supabase/migrations/20261204044017_step3_private_function_service_role_execution.sql');
const agencyAddon = read('supabase/migrations/20261204051019_step3_agency_profile_capacity_addons.sql');
const refundApi = read('app/api/telegram/stars/refund/route.js');
const libraryApi = read('app/api/premium/library/route.js');
const guideApi = read('app/api/library/guides/[slug]/route.js');
const libraryAccess = read('lib/dv-library-access.mjs');
const libraryPage = read('app/library/page.js');
const reader = read('app/library/[guideId]/page.js');
const assistant = read('app/components/DvAssistantPanel.js');
const photo = read('app/photo/page.js');
const profile = read('app/profile/page.js');
const provider = read('app/GlobalProvider.js');
const documents = read('app/components/DocumentsVault.js');
const eligibility = read('app/eligibility/page.js');
const preparation = read('app/preparation/page.js');
const photoCss = read('app/photo/family-photo.css');
const assistantCss = read('app/assistant/assistant.css');

assert.match(api,/\.update\(\{ status: 'expired'/);
assert.match(api,/ai_reset_at\.is\.null,ai_reset_at\.lte\./);
for (const field of ['plan_id','plan_name','expires_at','can_export_photo','max_profiles','used_profiles_count','ai_remaining','ai_quota_limit','ai_quota_type','unlocked_guides','has_winner_access']) {
  assert.ok(api.includes(field), 'entitlement response contains ' + field);
}
assert.match(api,/get_dv_plan_ai_quota_snapshot/);
assert.match(api,/dv_agency_profile_packs/);

assert.match(ai,/reserve_dv_plan_ai_quota/);
assert.match(ai,/commit_dv_plan_ai_quota/);
assert.match(ai,/release_dv_plan_ai_quota/);
assert.match(ai,/code: 'AI_QUOTA_EXCEEDED'/);
assert.match(ai,/status: 402/);
assert.ok(ai.indexOf('const committed = await commitReservation();') > ai.indexOf('const answer = extractAssistantText(gatewayPayload);'));
assert.match(ai,/getCommittedQuotaSnapshot/);
assert.match(aiAlias,/export \{ POST \} from '\.\.\/\.\.\/ai-assistant\/route\.js'/);

assert.match(claim,/auth\.getUser\(token\)/);
assert.match(claim,/claim_dv_profile_slot/);
assert.match(claim,/SLOTS_LIMIT_REACHED/);
assert.match(claim,/PHOTO_EXPORT_NOT_ALLOWED/);
assert.match(slotRpc,/private\.dv_ai_assistant_reservations/);
assert.match(slotRpc,/reserve_dv_plan_ai_quota/);
assert.match(slotRpc,/commit_dv_plan_ai_quota/);
assert.match(slotRpc,/claim_dv_profile_slot/);
assert.match(snapshotRpc,/get_dv_plan_ai_quota_snapshot/);
assert.match(snapshotRpc,/package_remaining/);
assert.match(privateGrants,/grant execute on function private\.reserve_dv_plan_ai_quota/);
assert.match(privateGrants,/grant execute on function private\.claim_dv_profile_slot/);

assert.match(libraryAccess,/intro: \['photo'\]/);
assert.match(libraryAccess,/pre_entry: \['photo','eligibility','entry-rules','anti-scam'\]/);
assert.match(libraryAccess,/winner-process','ds260','interview','medical'/);
assert.match(libraryAccess,/sections: firstChapter/);
assert.match(libraryAccess,/getGuideCatalogForPlan/);
assert.match(libraryApi,/x-dv-client/);
assert.match(libraryApi,/deriveDvAccess/);
assert.match(libraryApi,/getGuideCatalogForPlan/);
assert.match(guideApi,/x-dv-client/);
assert.match(guideApi,/deriveDvAccess/);
assert.match(guideApi,/getGuideForPlan/);
assert.match(reader,/api\/library\/guides\//);
assert.match(reader,/x-dv-client/);
assert.match(libraryPage,/isTelegramMiniApp/);
assert.match(libraryPage,/native-library-locked-panel/);
assert.match(reader,/guide-reader-preview-unlock/);

assert.match(assistant,/response\.status === 402/);
assert.match(assistant,/quotaBlocked && quotaRemaining === 0/);
assert.match(assistant,/packageRemaining/);
assert.match(assistant,/dv-assistant-quota-indicator/);
assert.match(assistantCss,/dv-assistant-quota-indicator/);

assert.match(photo,/\/api\/profiles\/claim-slot/);
assert.match(photo,/crypto\.randomUUID\(\)/);
assert.match(photo,/dv-photo-family-slot-rail/);
assert.match(photo,/supportsFamilyPhotoSlots/);
assert.match(photo,/isTelegramMiniApp && !supportsFamilyPhotoSlots/);
assert.match(photo,/isTelegramMiniApp && !hasPhotoPassAccess/);
assert.match(photo,/ref_spouse/);
assert.match(photo,/openAgencyPaywall/);
assert.match(photo,/currentPlanId === 'agency_pack_25'/);
assert.match(photo,/photoProfileLimit/);
assert.match(photoCss,/dv-photo-family-slot-rail/);
assert.match(agencyAddon,/dv_agency_profile_packs/);
assert.match(agencyAddon,/agency_pack_not_exhausted/);
assert.match(agencyAddon,/addon_pack/);
assert.match(agencyAddon,/profiles_used_count > 0/);
assert.match(refundApi,/Agency add-on refund preflight failed/);
assert.match(refundApi,/Дополнительный пакет нельзя вернуть после использования хотя бы одного места/);
assert.ok(refundApi.indexOf('Agency add-on packs can only be refunded') < refundApi.indexOf("callTelegram('refundStarPayment'"));

assert.match(profile,/planNames/);
assert.match(profile,/Безлимит для 1 человека/);
assert.match(profile,/agency_extra_packs|max_profiles/);
assert.match(provider,/entitlementSummary/);
assert.match(documents,/Мы принципиально не запрашиваем номер и скан вашего паспорта — все данные сохраняются только на вашем устройстве/);
assert.match(documents,/Как самому сделать JPEG-скан паспорта ≤ 5 МБ/);
assert.doesNotMatch(documents,/FileReader|FormData|navigator\.sendBeacon/);
assert.match(documents,/openWinnerPaywall\(\{ onPaid: \(\) => applySelectionCheck/);
assert.match(eligibility,/Удвойте шанс на выигрыш в DV-2027/);
assert.match(eligibility,/isTelegramMiniApp && eligibilityForm\.marriedAtEntry/);
assert.match(preparation,/Откройте Гайд №3 в Библиотеке/);
assert.match(preparation,/isTelegramMiniApp \?/);

console.log('Step 3 entitlement, AI quota, profile slot, Agency add-on, Library preview and TMA isolation checks passed.');
