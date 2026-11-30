import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (path) => fs.readFileSync(path, 'utf8');
const page = read('app/library/page.js');
const css = read('app/design-system.css');
const shell = read('app/components/NativeShell.js');
const e2e = read('e2e/journey.spec.mjs');
const packageJson = JSON.parse(read('package.json'));

const checks = [
  ['Library uses one large native header and the Apple subtitle',
    (page.match(/className="wizard-header-native fade-slide-up"/g) || []).length === 1 &&
    page.includes('<h2>Библиотека</h2>') &&
    page.includes('Официальные инструкции и руководства')],
  ['Library no longer renders a fixed home action or the legacy fullscreen wizard wrapper',
    !page.includes('bottom-action-bar') &&
    !page.includes('На главную') &&
    !page.includes('fullscreen-wizard')],
  ['Premium access gate, navigation CTA and loading state are preserved',
    page.includes('!hasPremiumAccess') &&
    page.includes('accessLoading') &&
    page.includes('native-library-locked-panel') &&
    page.includes("handleNav('premium')")],
  ['Official library notice and source link remain available',
    page.includes('premiumLibraryNotice') &&
    page.includes('premiumLibraryNotice.sourceUrl') &&
    page.includes('target="_blank" rel="noreferrer"')],
  ['iOS-style search keeps controlled input, clear action and normalized search',
    page.includes('native-library-search') &&
    page.includes('value={librarySearch}') &&
    page.includes("setLibrarySearch('')") &&
    page.includes('normalizedLibrarySearch')],
  ['Search keeps chapter deep links and empty-result feedback',
    page.includes('result.chapterIndex >= 0') &&
    page.includes('?chapter=') &&
    page.includes('Ничего не найдено')],
  ['Guide list keeps read state and saved reading progress',
    page.includes('libraryReadIds.includes(guide.id)') &&
    page.includes('libraryPositions[guide.id]?.progress') &&
    page.includes('dv-navigator-library-position-')],
  ['Guide metadata uses premium blue and the icon uses a soft gradient',
    css.includes('.native-library-page .guide-meta-native') &&
    css.includes('color: var(--brand-blue);') &&
    css.includes('.native-library-page .guide-icon-wrap') &&
    css.includes('linear-gradient(135deg, #0A84FF 0%, #0058DD 100%)')],
  ['Guide cards are frameless with rounded native surfaces',
    css.includes('.native-library-page .native-guide-card') &&
    css.includes('border: 0;') &&
    css.includes('border-radius: 21px;')],
  ['Library no longer reserves fixed-action-bar space in NativeShell',
    !shell.includes("'winner', 'library', 'premium'") &&
    shell.includes("'winner', 'premium'")],
  ['Guest E2E covers the large title, missing home button and tab-bar-only layout',
    e2e.includes('.native-library-page .wizard-header-native') &&
    e2e.includes('На главную') &&
    e2e.includes('has-mobile-nav-only')],
  ['The Library UI regression suite is included in the production build',
    packageJson.scripts.build.includes('npm run test:library-ui') &&
    packageJson.scripts['test:library-ui'] === 'node scripts/library-page-smoke-test.mjs'],
];

let failed = 0;
for (const [label, passed] of checks) {
  console.log((passed ? 'PASS ' : 'FAIL ') + label);
  if (!passed) failed += 1;
}
console.log((checks.length - failed) + '/' + checks.length + ' Library UI checks passed.');
if (failed) process.exit(1);
