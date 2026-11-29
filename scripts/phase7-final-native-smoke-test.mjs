import fs from 'node:fs';

const page = fs.readFileSync('app/page.js', 'utf8');
const css = fs.readFileSync('app/design-system.css', 'utf8');
const globalCss = fs.readFileSync('app/globals.css', 'utf8');
const layout = fs.readFileSync('app/layout.js', 'utf8');
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));

const checks = [
  ['the final native palette and light color scheme are defined', css.includes('color-scheme: light;') && css.includes('--accent: #0A1C2E;') && css.includes('--brand-blue: #0058DD;') && css.includes('--green-2: var(--brand-blue);') && layout.includes('name="color-scheme" content="light"')],
  ['the app-only scroll lock retains dynamic viewport sizing', css.includes('html.tma-scroll-locked,') && css.includes('overflow: hidden;') && css.includes('height: var(--dv-app-viewport-height, 100dvh);')],
  ['document scrolling remains locked while content keeps iOS momentum scrolling', css.includes('overscroll-behavior-y: none;') && css.includes('overflow-y: auto;') && css.includes('-webkit-overflow-scrolling: touch;')],
  ['bottom navigation is layered above the fixed wizard action bar', css.includes('z-index: 100;') && css.includes('z-index: 95;') && css.includes('bottom: calc(56px + env(safe-area-inset-bottom));')],
  ['short-height devices have a compact bottom action bar', css.includes('@media (max-height: 620px) and (max-width: 700px)') && css.includes('min-height: 44px;')],
  ['wizard validation errors are rendered inside the scrollable step container', page.includes('wizard-step-container') && page.includes('native-inline-error') && !page.includes("position: 'fixed', bottom: '130px'")],
  ['photo export errors use the same inline alert component', page.includes('photoExportMessage && !photoExportUrl && <div className="native-info-box error native-inline-error"')],
  ['PhotoLiveGuide is adapted to the final native palette', globalCss.includes('.photo-live-card') && css.includes('.native-app-shell .photo-live-card') && css.includes('var(--brand-blue)')],
  ['DocumentReadinessChecker is adapted without changing its local file logic', globalCss.includes('.document-checker-card') && css.includes('.native-document-wrapper .document-checker-card') && css.includes('.native-document-wrapper .document-file-picker')],
  ['PersonalJourneyCard is adapted without replacing the component', page.includes('<PersonalJourneyCard') && css.includes('.bento-journey .personal-journey-card') && css.includes('.plan-journey-card')],
  ['the assistant legacy component remains styled inside its native wrapper', css.includes('.native-assistant-wrapper .dv-assistant-panel') && css.includes('.native-assistant-wrapper .dv-assistant-form textarea')],
  ['reduced motion remains respected after the final design pass', css.includes('@media (prefers-reduced-motion: reduce)') && css.includes('.native-app-shell .fade-scale-in')],
  ['the Phase 7 regression suite is part of each production build', packageJson.scripts.build.includes('npm run test:phase7-final') && packageJson.scripts['test:phase7-final'] === 'node scripts/phase7-final-native-smoke-test.mjs'],
];

let failed = 0;
for (const [label, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
  if (!passed) failed += 1;
}
console.log(`${checks.length - failed}/${checks.length} Phase 7 final checks passed.`);
if (failed) process.exit(1);
