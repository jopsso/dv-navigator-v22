import fs from 'node:fs';

const page = fs.readFileSync('app/page.js', 'utf8');
const css = fs.readFileSync('app/design-system.css', 'utf8');
const e2e = fs.readFileSync('e2e/navigation.spec.mjs', 'utf8');
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const phase6Smoke = fs.readFileSync('scripts/phase6-native-smoke-test.mjs', 'utf8');
const mobileHeaderSmoke = fs.readFileSync('scripts/mobile-header-smoke-test.mjs', 'utf8');

const checks = [
  ['the scroll container no longer carries a transform entrance animation', !page.includes('content-wrap fade-scale-in') && page.includes('key={section} className={`content-wrap ${hasFixedActionBar ?')],
  ['fullscreen wizard no longer animates its fixed action-bar ancestor', !css.includes('position: relative;\n  animation: fadeSlideUp') && css.includes('.native-app-shell .fullscreen-wizard {\n  animation: none !important;')],
  ['eligibility and photo entrance effects run on inner step content', page.includes('className="wizard-step-container fade-slide-up"') && css.includes('.native-app-shell .fade-slide-up')],
  ['reduced-motion preference disables the moved content animation', css.includes('@media (prefers-reduced-motion: reduce)') && css.includes('.native-app-shell .fade-slide-up,')],
  ['Premium Library notification is a semantic details accordion', page.includes('<details className="native-list-group native-library-notice details-box fade-slide-up">') && page.includes('<summary className="native-library-notice-summary">') && page.includes('native-library-notice-body')],
  ['the disclosure has closed/open styles and an animated chevron', css.includes('.native-library-notice.details-box[open]') && css.includes('.native-library-notice-chevron') && css.includes('transform: rotate(90deg)')],
  ['Profile reset button keeps the stable native reader controls row', page.includes('className="reader-setting-controls compact"') && page.includes('className="reader-reset"') && css.includes('.native-profile-reader-row .reader-setting-controls.compact')],
  ['reset control occupies the fourth fixed grid column', css.includes('grid-template-columns: 36px minmax(0, 1fr) 36px minmax(72px, auto);') && css.includes('grid-column: 4;') && css.includes('min-width: 72px;')],
  ['Chromium tests cover both fixed-bar workflows and narrow Profile layout', e2e.includes('Phase 12 fixed wizard bars stay viewport-fixed') && e2e.includes('Phase 13 Profile reset control stays in its four-column grid')],
  ['legacy animation regression tests now assert the inner-container approach', phase6Smoke.includes('wizard-step-container fade-slide-up') && mobileHeaderSmoke.includes("!page.includes('content-wrap fade-scale-in')")],
  ['the Phase 12 smoke suite runs during production builds', packageJson.scripts.build.includes('npm run test:phase12-final') && packageJson.scripts['test:phase12-final'] === 'node scripts/phase12-fixed-bars-smoke-test.mjs'],
];

let failed = 0;
for (const [label, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
  if (!passed) failed += 1;
}
console.log(`${checks.length - failed}/${checks.length} Phase 12 fixed-bar checks passed.`);
if (failed) process.exit(1);
