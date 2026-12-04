import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path) => readFileSync(resolve(path), 'utf8');
const exists = (path) => assert.ok(existsSync(resolve(path)), 'Missing file: ' + path);

const profile = read('app/profile/page.js');
const winner = read('app/winner/page.js');
const library = read('app/library/page.js');
const premium = read('app/premium/page.js');
const provider = read('app/GlobalProvider.js');
const shell = read('app/components/NativeShell.js');
const nextConfig = read('next.config.mjs');
const packageJson = JSON.parse(read('package.json'));
const winnerApi = read('app/api/winner-center/content/route.js');
const libraryApi = read('app/api/premium/library/route.js');
const invoiceApi = read('app/api/telegram/stars/invoice/route.js');

for (const path of [
  'app/profile/page.js',
  'app/winner/page.js',
  'app/library/page.js',
  'app/premium/page.js',
  'app/library/[guideId]/page.js',
]) exists(path);

for (const [name, source] of [['Profile', profile], ['Winner Center', winner], ['Library', library], ['Premium', premium]]) {
  assert.match(source, /^'use client';/, name + ' must be a client route');
}

for (const pathPattern of [
  /from '\.\.\/GlobalProvider'/,
  /from '\.\.\/components\/AppUi'/,
]) assert.match(profile, pathPattern);
for (const source of [winner, library, premium]) {
  assert.match(source, /from '\.\.\/GlobalProvider'/);
  assert.match(source, /from '\.\.\/components\/AppUi'/);
}
for (const source of [profile, winner, library, premium]) {
  assert.match(source, /from '\.\.\/\.\.\/lib\//, 'Nested routes must import from the root lib folder');
}

assert.match(profile, /signInWithTelegram\(supabase\)/);
assert.match(profile, /user_profiles/);
assert.match(profile, /onSubmit=\{saveProfile\}/);
assert.match(profile, /signOut/);
assert.match(profile, /profile-v2-page/);
assert.match(profile, /adminAccessChecked|accessLoading/);
assert.match(profile, /href="\/privacy"/);
assert.match(profile, /href="\/terms"/);
assert.match(profile, /https:\/\/t\.me\/dvn_support/);
assert.match(profile, /aiQuotaSnapshot\?\.remaining/);
assert.match(profile, /journeyProgress\.progress/);
assert.match(profile, /ACTIVE_PROGRAM_CYCLE/);
assert.match(read('lib/dv-program-cycle.mjs'), /ACTIVE_PROGRAM_CYCLE = 'DV-2027'/);

assert.match(winner, /useChecklistProgress\(\)/);
assert.match(winner, /getWinnerProgress\(/);
assert.match(winner, /\/api\/winner-center\/content/);
assert.match(winner, /Authorization: 'Bearer '/);
assert.match(winner, /cache: 'no-store'/);
assert.match(winner, /dv_winner_profiles/);
assert.match(winner, /dv_winner_checklist_items/);
assert.match(winner, /applicantsCount < 1 \|\| applicantsCount > 20/);
assert.match(winner, /winnerContentRetry/);
assert.match(winner, /\/premium/);

assert.match(library, /findLibrarySearchResults\(/);
assert.match(library, /function renderSearchRows\(\)/);
assert.match(library, /searchResults\.map\(\(result\)/);
assert.match(library, /result\.chapterIndex >= 0/);
assert.match(library, /\/library\/' \+ encodeURIComponent\(result\.guideId\)/);
assert.match(library, /dv-navigator-library-read/);
assert.match(library, /dv-navigator-library-position-/);
assert.match(library, /\/api\/premium\/library/);
assert.match(library, /Authorization: 'Bearer '/);
assert.match(library, /cache: 'no-store'/);
assert.match(library, /hasPremiumAccess/);
assert.match(library, /<Link className="library-guide-row library-guide-search-row"/);
assert.match(library, /<Link className="library-guide-row"/);
assert.match(library, /library-stage-filter/);
assert.match(library, /library-notice-sheet/);
assert.match(library, /function renderGuideGroup/);

assert.match(premium, /NEXT_PUBLIC_TELEGRAM_STARS_ENABLED/);
assert.match(premium, /if \(!paymentsUiEnabled\)/);
assert.match(premium, /disabled=\{!session \|\| !paymentsUiEnabled/);
assert.match(premium, /premiumTermsAccepted/);
assert.match(premium, /dv_payment_orders/);
assert.match(premium, /order\.amount_stars/);
assert.match(premium, /status\.className/);
assert.match(premium, /refreshAccessData\?\.\(\)/);
assert.match(premium, /Покупки через Telegram Stars сейчас отключены/);

assert.match(provider, /accessLoading/);
assert.match(provider, /refreshAccessData/);
assert.match(provider, /deriveDvAccess\(premiumEntitlements, isAdmin, accessClock\)/);
assert.ok(shell.includes("const currentRoute = pathname.split('/')[1] || '';"));
for (const route of ['profile', 'winner', 'library', 'premium']) {
  assert.ok(shell.includes(route), 'Native shell should know /' + route);
}
assert.doesNotMatch(nextConfig, /beforeFiles|destination:\s*['"]\/['"]/);
assert.match(packageJson.scripts.build, /test:app-router-package3/);
assert.equal(packageJson.scripts['test:app-router-package3'], 'node scripts/app-router-package3-smoke-test.mjs');

assert.match(winnerApi, /readBearerToken\(request\)/);
assert.match(winnerApi, /auth\.getUser\(token\)/);
assert.match(winnerApi, /rpc\('is_dv_admin'\)/);
assert.match(winnerApi, /dv_user_entitlements/);
assert.match(winnerApi, /status: 403/);
assert.match(winnerApi, /Cache-Control.*no-store/);

assert.match(libraryApi, /readBearerToken\(request\)/);
assert.match(libraryApi, /auth\.getUser\(token\)/);
assert.match(libraryApi, /rpc\('is_dv_admin'\)/);
assert.match(libraryApi, /dv_user_entitlements/);
assert.match(libraryApi, /status: 403/);
assert.match(libraryApi, /Cache-Control.*no-store/);

assert.match(invoiceApi, /process\.env\.TELEGRAM_STARS_ENABLED !== 'true'/);
assert.match(invoiceApi, /пока выключены/);

console.log('All App Router Package 3 route, security, payment-gate and navigation checks passed.');
