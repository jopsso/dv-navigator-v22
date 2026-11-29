import fs from 'node:fs';

const page = fs.readFileSync('app/page.js', 'utf8');
const css = fs.readFileSync('app/design-system.css', 'utf8');
const reader = fs.readFileSync('app/library/[guideId]/page.js', 'utf8');
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));

const checks = [
  ['legacy footer is hidden from the app and reader surfaces', css.includes('.footer,\n.native-footer {\n  display: none !important;')],
  ['reader route receives a native light palette without JS changes', css.includes('.guide-reader-page,\n.guide-reader-state') && css.includes('.guide-reader-article {') && css.includes('background: var(--surface) !important;') && reader.includes('className="guide-reader-page"')],
  ['reader notice uses a neutral native list treatment', css.includes('.guide-reader-notice {') && css.includes('background: var(--surface) !important;') && css.includes('.guide-reader-notice-toggle strong')],
  ['premium library notice uses native list group markup and styling', page.includes('native-list-group native-library-notice') && css.includes('.native-app-shell .native-library-notice') && css.includes('background: var(--surface) !important;')],
  ['display name editor remains an isolated profile list group', page.includes('native-list-group native-profile-name-group') && css.includes('.native-profile-name-group') && css.includes('.native-profile-name-form .native-input')],
  ['Winner Center cycle is a select with the requested DV years', page.includes('<label>Программный год<select') && page.includes('value="DV-2026"') && page.includes('value="DV-2027"') && page.includes('value="DV-2028"')],
  ['Winner Center applicant count is a select with values 1–20', page.includes('<label>Количество заявителей<select') && page.includes('Array.from({ length: 20 }')],
  ['content bottom spacing is selected per section', page.includes('hasFixedActionBar') && page.includes('has-fixed-action-bar') && page.includes('has-mobile-nav-only') && css.includes('content-wrap.has-fixed-action-bar') && css.includes('content-wrap.has-mobile-nav-only')],
  ['fixed wizard action bar clears the full mobile tab bar height', css.includes('bottom: calc(66px + env(safe-area-inset-bottom));')],
  ['the new regression suite runs as part of production builds', packageJson.scripts.build.includes('npm run test:phase11-final') && packageJson.scripts['test:phase11-final'] === 'node scripts/phase11-final-layout-smoke-test.mjs'],
];

let failed = 0;
for (const [label, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
  if (!passed) failed += 1;
}
console.log(`${checks.length - failed}/${checks.length} Phase 11 final integration checks passed.`);
if (failed) process.exit(1);
