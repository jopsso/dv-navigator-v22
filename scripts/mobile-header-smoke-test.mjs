import fs from 'node:fs';
import assert from 'node:assert/strict';

const page = fs.readFileSync('app/page.js', 'utf8');
const css = fs.readFileSync('app/design-system.css', 'utf8');
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));

const checks = [
  ['the added contextual mobile banner and its content are removed', !page.includes('mobileHeader') && !page.includes('topbar-mobile-') && !css.includes('topbar-mobile-')],
  ['the topbar is completely hidden on mobile screens', /@media \(max-width: 700px\)[\s\S]*?\.topbar \{ display: none; \}/.test(css)],
  ['desktop topbar remains intact', page.includes('className="topbar"') && page.includes('className="topbar-context"') && page.includes('className="topbar-status"')],
  ['section page headings remain visible in the normal content area', page.includes('content-wrap ${hasFixedActionBar ?') && !page.includes('content-wrap fade-scale-in') && page.includes('has-fixed-action-bar') && page.includes('has-mobile-nav-only') && !page.includes('mobile-contextual-content') && !css.includes('mobile-contextual-content')],
  ['native library search is not suppressed by mobile-header styles', page.includes('className="native-search-bar"') && !css.includes('.mobile-contextual-content .native-search-bar')],
  ['news cycle filter remains in the native news section content', page.includes('className="native-field phase4-news-filter"') && page.includes('className="native-select"') && !css.includes('.mobile-contextual-content .phase4-news-filter')],
  ['mobile bottom navigation still provides access to Profile', page.includes("id: 'profile', label: 'Профиль'") && page.includes('className="mobile-nav"')],
  ['reader-size settings remain available in native Profile', page.includes('className="reader-setting-controls compact"') && page.includes('Уменьшить размер текста') && page.includes('Увеличить размер текста')],
  ['the removed global reader-size buttons are not reintroduced', !page.includes('className="reader-quick-controls"') && !page.includes('Уменьшить текст">A−')],
  ['removal regression test remains part of the production build', packageJson.scripts.build.includes('npm run test:mobile-header') && packageJson.scripts['test:mobile-header'] === 'node scripts/mobile-header-smoke-test.mjs'],
];

let failed = 0;
for (const [label, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
  if (!passed) failed += 1;
}
console.log(`${checks.length - failed}/${checks.length} mobile topbar removal checks passed.`);
if (failed) process.exit(1);
