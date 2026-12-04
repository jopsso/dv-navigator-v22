import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const exists = (path) => assert.ok(existsSync(resolve(root, path)), `Missing route file: ${path}`);

const eligibility = read('app/eligibility/page.js');
const photo = read('app/photo/page.js');
const home = read('app/page.js');
const tools = read('app/tools/page.js');
const nextConfig = read('next.config.mjs');
const shell = read('app/components/NativeShell.js');
const rootLayout = read('app/layout.js');
const assistantPage = read('app/assistant/page.js');
const provider = read('app/GlobalProvider.js');
const photoModelWorkflow = read('.github/workflows/photo-model-validation.yml');
const css = read('app/design-system.css');
const globalCss = read('app/globals.css');
const photoCss = read('app/photo/photo-workbench.css');

const packageJson = JSON.parse(read('package.json'));

exists('app/eligibility/page.js');
exists('app/photo/page.js');

assert.match(eligibility, /^'use client';/);
assert.match(eligibility, /from '\.\.\/\.\.\/lib\/supabase'/);
assert.match(eligibility, /from '\.\.\/\.\.\/lib\/countries\.mjs'/);
assert.match(eligibility, /from '\.\.\/\.\.\/lib\/eligibility\.mjs'/);
assert.match(eligibility, /evaluateDvEligibility\(eligibilityForm, activeCycleConfig, configError\)/);
assert.match(eligibility, /dv_cycle_country_lists/);
assert.match(eligibility, /user_eligibility_checks/);
assert.match(eligibility, /saveEligibilityToProfile/);
assert.match(eligibility, /eligibilityHistoryMessage/);
for (const field of [
  'birthCountry', 'marriedAtEntry', 'spouseCountry', 'spouseWillEnterTogether',
  'motherCountry', 'fatherCountry', 'parentBornOrResidentInBirthCountry',
  'education', 'workTwoYearsLastFive', 'workQualificationConfirmed', 'occupation',
]) assert.ok(eligibility.includes(field), `Eligibility form retains ${field}`);

assert.match(eligibility, /OFFICIAL_DV_QUALIFICATIONS/);
assert.match(eligibility, /ONET_SEARCH/);
assert.match(eligibility, /cycleListLastVerifiedAt/);
assert.match(eligibility, /cycleListSource/);
assert.match(eligibility, /eligibility-result-footer/);
assert.match(eligibility, /Окончательное решение принимает Госдепартамент США/);

assert.match(photo, /^'use client';/);

assert.match(photo, /import '\.\/photo-workbench\.css';\nimport '\.\/family-photo\.css'/);
assert.match(photoCss, /\.photo-result-screen/);
assert.match(photoCss, /\.apple-photo-result-screen/);
assert.match(photoCss, /\.photo-family-results/);
assert.doesNotMatch(globalCss, /\.photo-checker-layout\s*\{/);
assert.doesNotMatch(css, /\.apple-photo-result-screen\s*\{/);
assert.match(css, /\.native-app-shell \.mobile-nav/);
assert.doesNotMatch(photoCss, /\.native-app-shell \.mobile-nav/);

assert.doesNotMatch(photoModelWorkflow, /app\/photo\/\*\*/);
assert.doesNotMatch(photoModelWorkflow, /scripts\/photo-\*\.mjs/);
assert.doesNotMatch(photoModelWorkflow, /package\.json/);
assert.match(photoModelWorkflow, /package-lock\.json/);
assert.match(photoModelWorkflow, /lib\/dv-smart-photo-validator\.mjs/);
assert.match(photoModelWorkflow, /lib\/photo-\*\.mjs/);
assert.match(photoModelWorkflow, /public\/photo-accessory-inference-worker\.js/);

assert.equal((photoCss.match(/\{/g) || []).length, (photoCss.match(/\}/g) || []).length);
assert.match(photo, /from '\.\.\/\.\.\/lib\/photo-checker\.mjs'/);
assert.match(photo, /from '\.\.\/\.\.\/lib\/dv-smart-photo-validator\.mjs'/);
assert.doesNotMatch(photo, /from '\.\.\/\.\.\/lib\/photo-vision\.mjs'/);
assert.doesNotMatch(photo, /PhotoLiveGuide|DV SMART CAMERA/);
assert.match(photo, /DV Smart Photo Validator/);
assert.match(photo, /analyzeDvSmartPhoto/);
assert.match(photo, /inspectPhotoBatch/);
assert.match(photo, /maxPhotoBatchSize = isTelegramMiniApp && currentPlanId === 'agency_pack_25'/);
assert.match(photo, /: 8;/);
assert.doesNotMatch(photo, /detectPhotoFace|analyzePhotoSegmentation|analyzePhotoPixels/);
assert.match(photo, /getPhotoCropPlan/);
assert.doesNotMatch(photo, /buildPhotoExportAudit|photoExportAudit|canDownloadPhotoExport/,
  'single-photo prepared-file output no longer uses the duplicate manual-review download gate');
assert.match(photo, /photo-result-checklist/);
assert.match(photo, /photo-result-manual-row/);
assert.match(photo, /photo-export-audit-disclosure/);
assert.match(photo, /photoExportMeta\.technicalReport\?\.checks/);
assert.match(photo, /PHOTO_FAMILY_MANUAL_CHECKS\.map/,
  'the four primary manual checks remain available for each family member');
assert.match(photo, /photoExportBusy/);
assert.match(photo, /inspectBrowserPhotoFile/);
assert.match(photo, /getPhotoFileAssessment/);
assert.match(photo, /URL\.revokeObjectURL/);
assert.equal((photo.match(/fetch\(/g) || []).length, 1,
  'the photo page sends only one metadata-only request to claim a profile slot');
assert.match(photo, /fetch\('\/api\/profiles\/claim-slot'/);
assert.match(photo, /profile_slot_id: String\(participant\.id/);
assert.doesNotMatch(photo, /FormData|XMLHttpRequest|navigator\.sendBeacon/);

assert.doesNotMatch(home, /photo-checker\.mjs|photo-vision\.mjs|countries\.mjs|eligibility\.mjs/);
assert.doesNotMatch(home, /PhotoLiveGuide/);
assert.ok(tools.includes("id: 'eligibility'"));
assert.ok(tools.includes("id: 'photo'"));
assert.ok(tools.includes("id: 'documents'"));
assert.ok(tools.includes("id: 'assistant'"));
assert.ok(tools.includes("id: 'news'"));
assert.equal((tools.match(/id: '(eligibility|photo|documents|assistant|news)'/g) || []).length, 5);
assert.match(tools, /<header className="wizard-header-native/);
assert.match(tools, /<h2>Сервисы<\/h2>/);
assert.match(tools, /<button[\s\S]*className="native-list-item tools-service-item"/);
assert.match(tools, /tools-service-icon--\$\{item\.tone\}/);
assert.match(tools, /tools-service-note/);
assert.doesNotMatch(tools, /tools-hub-note|native-info-box/);
assert.match(shell, /import dynamic from 'next\/dynamic'/);
assert.match(shell, /dynamic\(\(\) => import\('\.\/PaywallSheetHost'\)/);
assert.match(shell, /\{paywallRequest \? <PaywallSheetHost \/> : null\}/);
assert.doesNotMatch(shell, /import PaywallSheetHost from/);
assert.doesNotMatch(rootLayout, /assistant\/assistant\.css/);
assert.match(assistantPage, /import '\.\/assistant\.css'/);
assert.match(provider, /getNextAccessBoundary\(premiumEntitlements, now\)/);
assert.match(provider, /document\.addEventListener\('visibilitychange', syncWhenVisible\)/);
assert.match(provider, /window\.addEventListener\('pageshow', syncAccessClock\)/);
assert.doesNotMatch(provider, /setInterval\(\(\) => setAccessClock\(Date\.now\(\)\), 30000\)/);
assert.match(shell, /label: 'Сервисы', short: 'Сервисы'/);
assert.doesNotMatch(shell, /className="topbar"|SECTION_LABELS/);
assert.match(css, /\.wizard-header-native h2\s*\{[^}]*font-size:\s*32px/);
assert.match(css, /\.tools-service-icon--eligibility/);
assert.match(css, /\.tools-service-icon--photo/);
assert.match(css, /\.tools-service-icon--documents/);
assert.match(css, /\.tools-service-icon--assistant/);
assert.match(css, /\.tools-service-icon--news/);
assert.ok(shell.includes("'eligibility', 'photo'"));

const legacyRoutes = nextConfig.split('const legacySectionRoutes = [')[1]?.split('];')[0] || '';
for (const routeName of ['eligibility', 'photo']) {
  assert.ok(!legacyRoutes.includes(`'${routeName}'`), `/${routeName} must not be rewritten to home`);
}
assert.ok(packageJson.scripts.build.includes('npm run test:phase2-native'));

let depth = 0;
for (const char of css) {
  if (char === '{') depth += 1;
  else if (char === '}') depth -= 1;
  assert.ok(depth >= 0, 'CSS braces must stay balanced');
}
assert.equal(depth, 0);

console.log('All Phase 2 Eligibility and Photo Checker extraction checks passed.');
