import fs from 'node:fs';

const page = fs.readFileSync('app/page.js', 'utf8');
const assistant = fs.readFileSync('app/components/DvAssistantPanel.js', 'utf8');
const css = fs.readFileSync('app/design-system.css', 'utf8');
const e2e = fs.readFileSync('e2e/navigation.spec.mjs', 'utf8');
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));

const checks = [
  ['Photo Checker, News and Profile no longer render legacy privacy alert boxes',
    !page.includes('native-info-box privacy') &&
    !page.includes('phase4-news-notice') &&
    !page.includes('native-profile-privacy')],
  ['AI Assistant removes the legacy lock privacy banner but keeps its service disclaimer',
    !assistant.includes('dv-assistant-privacy') && assistant.includes('dv-assistant-trust')],
  ['Profile still exposes privacy, terms and account deletion resources',
    page.includes('href="/privacy"') && page.includes('href="/terms"') && page.includes('https://t.me/dvn_support')],
  ['Preparation reminder is a native list group with a calendar list icon',
    page.includes('native-list-group native-preparation-reminder') &&
    page.includes('<span className="list-icon"><Icon name="calendar" size={18}/>') &&
    page.includes('native-preparation-reminder-copy')],
  ['Preparation calendar icon uses the shared neutral blue icon treatment',
    css.includes('.native-app-shell .native-preparation-reminder .list-icon') &&
    css.includes('background: var(--accent-soft);') &&
    css.includes('color: var(--brand-blue);')],
  ['Profile reader size controls use a constrained four-column CSS grid',
    css.includes('grid-template-columns: 36px minmax(0, 1fr) 36px minmax(72px, auto);') &&
    css.includes('.native-profile-reader-row .reader-setting-controls.compact .reader-reset') &&
    css.includes('grid-column: 4;')],
  ['Mobile wizard content reserves 90px plus the safe area above its fixed actions',
    css.includes('padding-bottom: calc(90px + env(safe-area-inset-bottom));')],
  ['Fixed wizard action bar has a solid surface and an explicit stacking level',
    css.includes('.native-app-shell .bottom-action-bar {\n    z-index: 120;') &&
    css.includes('background: var(--bg);') &&
    css.includes('backdrop-filter: none;')],
  ['Premium Library keeps the Phase 12 semantic disclosure accordion',
    page.includes('<details className="native-list-group native-library-notice details-box fade-slide-up">') &&
    page.includes('<summary className="native-library-notice-summary">') &&
    page.includes('native-library-notice-body')],
  ['Chromium covers grid bounds, reminder icon colors and fixed action bar layering',
    e2e.includes('Phase 13 Profile reset control stays in its four-column grid') &&
    e2e.includes('Phase 13 Preparation reminder uses the neutral native calendar icon') &&
    e2e.includes('backgroundColor')],
  ['The Phase 13 smoke suite is part of every production build',
    packageJson.scripts.build.includes('npm run test:phase13-final') &&
    packageJson.scripts['test:phase13-final'] === 'node scripts/phase13-native-notices-layout-smoke-test.mjs'],
];

let failed = 0;
for (const [label, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
  if (!passed) failed += 1;
}
console.log(`${checks.length - failed}/${checks.length} Phase 13 native notice/layout checks passed.`);
if (failed) process.exit(1);
