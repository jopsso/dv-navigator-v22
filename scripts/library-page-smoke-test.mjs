import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (path) => fs.readFileSync(path, 'utf8');
const page = read('app/library/page.js');
const globalCss = read('app/design-system.css');
const libraryCss = read('app/library/library.css');
const css = globalCss + '\n' + libraryCss;
const workflow = read('.github/workflows/e2e.yml');
const shell = read('app/components/NativeShell.js');
const e2e = read('e2e/journey.spec.mjs');
const packageJson = JSON.parse(read('package.json'));
const provider = read('app/GlobalProvider.js');
const access = read('lib/dv-library-access.mjs');
const entitlementRoute = read('app/api/me/entitlements/route.js');
const libraryRoute = read('app/api/library/guides/route.js');

const checks = [
  ['Library has the large native title and concise knowledge-base subtitle',
    (page.match(/className="wizard-header-native fade-slide-up"/g) || []).length === 1 &&
    page.includes('<h2 className="t-display">Библиотека</h2>') &&
    page.includes('Проверенные руководства и правила DV')],
  ['Premium access gate, navigation CTA and loading state are preserved',
    page.includes('!hasPremiumAccess') &&
    page.includes('accessLoading') &&
    page.includes('native-library-locked-panel') &&
    page.includes("handleNav('premium')")],
  ['Urgent notice is a compact banner and opens a separate modal sheet',
    page.includes('library-notice-banner') &&
    page.includes('setNoticeOpen(true)') &&
    page.includes('library-notice-sheet') &&
    page.includes('premiumLibraryNotice.sourceUrl')],
  ['Search is live, accessible and supports clear action',
    page.includes('native-library-search') &&
    page.includes('value={librarySearch}') &&
    page.includes("setLibrarySearch('')") &&
    page.includes('normalizedLibrarySearch') &&
    page.includes('Поиск по правилам и гайдам...')],
  ['Stage segmented control filters the two guide groups',
    page.includes('libraryStage') && page.includes('library-stage-filter') &&
    page.includes("id: 'entry'") &&
    page.includes("id: 'selected'") &&
    page.includes('До подачи заявки') &&
    page.includes('После отбора (DS-260 и виза)')],
  ['Eight guide rows use category colors and live read/progress status',
    page.includes('guide-icon-wrap--') &&
    page.includes('guideProgressLabel') &&
    page.includes('Прочитано ✓') &&
    page.includes("Math.round(readingProgress) + '% ›'") &&
    page.includes("(guide.readingMinutes || 8) + ' мин. ›'")],
  ['Guide locks read the shared unlocked_guide IDs from the entitlements response',
    provider.includes('payload.unlocked_guides') &&
    provider.includes('unlockedGuideIds') &&
    page.includes('isGuideUnlockedByEntitlements(guide, unlockedGuideIds)') &&
    page.includes('isGuideUnlockedByEntitlements(matchedGuide, unlockedGuideIds)') &&
    access.includes("'documents'") &&
    !access.includes("'winner-process'") &&
    entitlementRoute.includes('getUnlockedGuideIds(planId, isAdmin)') &&
    libraryRoute.includes('getGuideCatalogForPlan(PREMIUM_GUIDES, planId, isAdmin)')],
  ['External State Department link keeps its arrow with the final word',
    page.includes('library-external-link-tail') &&
    page.includes('Госдепартамента&nbsp;↗') &&
    libraryCss.includes('.library-external-link-tail') &&
    libraryCss.includes('white-space: nowrap;')],
  ['Search keeps chapter deep links and clear empty-state feedback',
    page.includes('result.chapterIndex >= 0') &&
    page.includes('?chapter=') &&
    page.includes('Ничего не найдено')],
  ['Read state and locally saved reading progress remain available',
    page.includes('libraryReadIds.includes(guide.id)') &&
    page.includes('libraryPositions[guide.id]?.progress') &&
    page.includes('dv-navigator-library-position-')],
  ['Search icon has a visible contrast color and colored icon families are defined',
    css.includes('.native-library-search > svg') &&
    css.includes('color: #8E8E93') &&
    ['purple', 'green', 'orange', 'red', 'blue', 'indigo', 'teal', 'mint'].every((tone) => css.includes('guide-icon-wrap--' + tone))],
  ['Grouped cards keep iOS surfaces and separators',
    css.includes('.library-guide-group') &&
    css.includes('border-radius: 17px') &&
    css.includes('.library-guide-row + .library-guide-row')],
  ['Library no longer reserves fixed-action-bar space in NativeShell',
    !shell.includes("'winner', 'library', 'premium'") &&
    shell.includes("'winner', 'premium'")],
  ['Journey E2E preserves the large title and the single-page dashboard return contract',
    e2e.includes('.native-library-page .wizard-header-native') &&
    e2e.includes('На главную') &&
    e2e.includes('single-page-standard-content')],
  ['Library route styles are loaded only with Library pages and checked in CI',
    page.includes("import './library.css'") &&
    !globalCss.includes('DV NAVIGATOR LIBRARY HUB') &&
    !globalCss.includes('.native-app-shell .native-library-page.library-hub .wizard-header-native h2') &&
    libraryCss.includes('DV NAVIGATOR LIBRARY HUB') &&
    workflow.includes('npm run test:library-ui') &&
    packageJson.scripts['test:library-ui'] === 'node scripts/library-page-smoke-test.mjs'],
];

let failed = 0;
for (const [label, passed] of checks) {
  console.log((passed ? 'PASS ' : 'FAIL ') + label);
  if (!passed) failed += 1;
}
console.log((checks.length - failed) + '/' + checks.length + ' Library UI checks passed.');
if (failed) process.exit(1);
