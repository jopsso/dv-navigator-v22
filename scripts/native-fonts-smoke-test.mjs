import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');
const layout = read('app/layout.js');
const globalCss = read('app/globals.css');
const packageJson = JSON.parse(read('package.json'));
const workflow = read('.github/workflows/e2e.yml');
const performanceSpec = read('e2e/performance-baseline.spec.mjs');

const checks = [
  ['Root layout does not request Google Fonts or preconnect to their hosts',
    !layout.includes('fonts.googleapis.com') &&
    !layout.includes('fonts.gstatic.com')],
  ['Global body typography uses platform-native system fonts',
    /body\s*\{[^}]*font-family:\s*system-ui,\s*-apple-system,\s*BlinkMacSystemFont,\s*'Segoe UI',\s*Roboto,\s*sans-serif/s.test(globalCss)],
  ['Library reader typography uses platform-native system fonts',
    /\.guide-reader-page\s*\{[^}]*font-family:\s*system-ui,\s*-apple-system,\s*BlinkMacSystemFont,\s*'Segoe UI',\s*Roboto,\s*sans-serif/s.test(globalCss)],
  ['No global stylesheet rule still depends on Manrope being downloaded',
    !/Manrope/i.test(globalCss)],
  ['Performance baseline records font resource count and transfer bytes',
    performanceSpec.includes('fontResourceCount: fontResources.length') &&
    performanceSpec.includes('fontTransferBytes: fontResources.reduce')],
  ['Performance baseline fails when a Google Fonts request returns',
    performanceSpec.includes('externalFontRequestCount') &&
    performanceSpec.includes('expect(result.externalFontRequestCount').],
  ['Native font regression guard is registered in package scripts and CI',
    packageJson.scripts['test:native-fonts'] === 'node scripts/native-fonts-smoke-test.mjs' &&
    workflow.includes('npm run test:native-fonts')],
];

for (const [name, passed] of checks) {
  assert.equal(passed, true, name);
  console.log('PASS ' + name);
}

const bodyOpen = globalCss.indexOf('body {');
const bodyClose = globalCss.indexOf('}', bodyOpen);
assert.ok(bodyOpen >= 0 && bodyClose > bodyOpen, 'body typography block exists');
console.log('All native font checks passed.');
