import fs from 'node:fs';
import assert from 'node:assert/strict';

const page = fs.readFileSync('app/page.js', 'utf8');
const css = fs.readFileSync('app/design-system.css', 'utf8');
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));

const checks = [
  ['mobile header has section-specific context', page.includes('const mobileHeader = (() => {') && page.includes("case 'eligibility':") && page.includes("case 'photo':") && page.includes("case 'documents':") && page.includes("case 'assistant':") && page.includes("case 'winner':") && page.includes("case 'library':") && page.includes("case 'premium':") && page.includes("case 'news':") && page.includes("case 'profile':")],
  ['reader-size buttons are removed from the global topbar', !page.includes('className="reader-quick-controls"') && !page.includes('Уменьшить текст">A−')],
  ['reader-size controls remain available in profile settings', page.includes('className="reader-setting-controls"') && page.includes('Уменьшить размер текста') && page.includes('Увеличить размер текста')],
  ['profile shortcut remains in the topbar', page.includes('className="profile-chip"') && page.includes('navigateToSection(\'profile\')')],
  ['home header shows selected cycle and next step', page.includes("eyebrow: selectedCycle + ' · ЛИЧНЫЙ МАРШРУТ'") && page.includes("'Следующий шаг: ' + personalJourney.stageTitle")],
  ['preparation and Winner Center expose real progress values', page.includes('preparationJourney.completed') && page.includes('preparationJourney.progress') && page.includes('winnerProgress.percent')],
  ['assistant header only shows quota when the real remaining count is known', page.includes('Number.isFinite(aiQuotaSnapshot?.remaining)') && page.includes("'Осталось ' + aiQuotaSnapshot.remaining + ' из 15 вопросов сегодня'")],
  ['news cycle filter is wired to the existing news filter state', page.includes('id="mobile-news-cycle-filter"') && page.includes('value={newsCycleFilter}') && page.includes('setNewsCycleFilter(event.target.value)')],
  ['library header search reuses the existing library search state', page.includes('id="mobile-library-search"') && page.includes('value={librarySearch}') && page.includes('setLibrarySearch(event.target.value)')],
  ['page headings are moved into the contextual mobile header without changing desktop headings', page.includes('mobile-contextual-content') && css.includes('.mobile-contextual-content .page-heading { display: none !important; }')],
  ['mobile header has compact responsive layout and visible profile affordance', css.includes('Stage 11 — contextual mobile headers') && css.includes('.topbar-mobile-heading {') && css.includes('.topbar .profile-chip')],
  ['duplicate library search and news filter are hidden only in the mobile content area', css.includes('.mobile-contextual-content .library-search { display: none !important; }') && css.includes('.mobile-contextual-content .updates-filter-row label { display: none !important; }')],
  ['new header smoke test runs as part of production build', packageJson.scripts.build.includes('npm run test:mobile-header') && packageJson.scripts['test:mobile-header'] === 'node scripts/mobile-header-smoke-test.mjs'],
];

let failed = 0;
for (const [label, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
  if (!passed) failed += 1;
}
console.log(`${checks.length - failed}/${checks.length} mobile header checks passed.`);
if (failed) process.exit(1);
