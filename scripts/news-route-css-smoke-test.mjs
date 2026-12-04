import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');
const page = read('app/news/page.js');
const globalCss = read('app/design-system.css');
const routeCss = read('app/news/news.css');
const packageJson = JSON.parse(read('package.json'));
const workflow = read('.github/workflows/e2e.yml');
const performanceSpec = read('e2e/performance-baseline.spec.mjs');

const checks = [
  ['News imports its own route stylesheet', page.includes("import './news.css';")],
  ['Editorial card and disclosure styles live in the route stylesheet', 
    routeCss.includes('.native-news-list') &&
    routeCss.includes('.native-news-card') &&
    routeCss.includes('.news-details-native') &&
    routeCss.includes('.news-verification-footer')],
  ['News-specific styles are no longer in the global stylesheet',
    !globalCss.includes('.native-news-card') &&
    !globalCss.includes('.news-details-native') &&
    !globalCss.includes('.news-verification-footer') &&
    !globalCss.includes('.service-workspace--news')],
  ['Shared official source-link styles remain global for other screens',
    globalCss.includes('.native-source-item {') &&
    globalCss.includes('.native-source-item .list-body') &&
    globalCss.includes('.native-source-item:hover')],
  ['Performance baseline records CSS transfer and decoded bytes as well as JavaScript',
    performanceSpec.includes('const stylesheets = resources.filter') &&
    performanceSpec.includes('cssTransferBytes: stylesheets.reduce') &&
    performanceSpec.includes('cssDecodedBytes: stylesheets.reduce') &&
    performanceSpec.includes('cssResourceCount: stylesheets.length')],
  ['Obsolete News empty-state, old body and filter selectors have been removed',
    !routeCss.includes('.native-news-empty') &&
    !routeCss.includes('.news-body-content') &&
    !routeCss.includes('.phase4-news-notice') &&
    !routeCss.includes('.phase4-news-filter')],
  ['AI assistant reduced-motion behavior stays global and is not coupled to News',
    globalCss.includes('.native-app-shell .dv-assistant-panel--modern *{ transition:none !important; }') &&
    !routeCss.includes('.native-app-shell .dv-assistant-panel--modern *')],
  ['News keeps responsive and reduced-motion behavior',
    routeCss.includes('@media (max-width:700px)') &&
    routeCss.includes('@media (prefers-reduced-motion:reduce)')],
  ['News route keeps its dedicated OLED dark-mode surface overrides',
    routeCss.includes('html[data-dv-theme="dark"] .native-app-shell .service-workspace--news .native-news-card')],
  ['The focused News CSS guard is registered in the package and CI',
    packageJson.scripts['test:news-route-css'] === 'node scripts/news-route-css-smoke-test.mjs' &&
    workflow.includes('npm run test:news-route-css')],
];

for (const [name, passed] of checks) {
  assert.equal(passed, true, name);
  console.log('PASS ' + name);
}

for (const [name, css] of [['global CSS', globalCss], ['News route CSS', routeCss]]) {
  let depth = 0;
  for (const ch of css) {
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    assert.ok(depth >= 0, name + ' braces remain correctly nested');
  }
  assert.equal(depth, 0, name + ' braces balance');
}
console.log('All News route stylesheet checks passed.');
