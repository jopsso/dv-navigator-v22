import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (path) => fs.readFileSync(path, 'utf8');
const page = read('app/page.js');
const css = read('app/design-system.css');
const admin = read('app/admin/page.js');
const assistant = read('app/components/DvAssistantPanel.js');
const packageJson = JSON.parse(read('package.json'));

const toolsStart = page.indexOf("{section === 'tools' &&");
const toolsEnd = page.indexOf("{section === 'documents' &&", toolsStart);
assert.ok(toolsStart >= 0 && toolsEnd > toolsStart, 'Tools section boundaries must remain identifiable');
const tools = page.slice(toolsStart, toolsEnd);

const checks = [
  ['Tools section is a six-row native list, not the legacy bento grid',
    tools.includes('native-list-group native-tools-list') &&
    (tools.match(/native-list-item native-tools-list-item/g) || []).length === 6 &&
    !tools.includes('tools-hub-grid') && !tools.includes('tools-hub-card')],
  ['Tools footnote uses native-info-box and contains no shield icon',
    tools.includes('native-info-box tools-hub-note') &&
    !tools.includes('Icon name="shield"') &&
    tools.includes('Проверки носят информационный характер.')],
  ['Admin news cycle is a select with an optional unassigned value',
    admin.includes('value={articleForm.cycle || \'\'}') &&
    admin.includes('Без привязки к циклу') &&
    !admin.includes('<label>Цикл DV<input value={articleForm.cycle}')],
  ['Admin program cycle is a required select',
    admin.includes('value={programForm.cycle || \'\'}') &&
    admin.includes('<option value="">Выберите цикл DV</option>') &&
    !admin.includes('<label>Цикл DV<input required value={programForm.cycle}')],
  ['Editing preserves historical cycle values outside the currently offered list',
    admin.includes('!DV_CYCLE_OPTIONS.includes(articleForm.cycle)') &&
    admin.includes('!DV_CYCLE_OPTIONS.includes(programForm.cycle)')],
  ['Eligibility parent section no longer renders the misleading helper below the Yes/No choice',
    !page.includes('Простое посещение, учёба или временная работа обычно не означают проживание.') &&
    page.includes('parentBornOrResidentInBirthCountry')],
  ['Telegram WebView keyboard detection uses viewport resize and text-field focus',
    page.includes('window.visualViewport?.height') &&
    page.includes('document.addEventListener(\'focusin\', syncViewportHeight, true)') &&
    page.includes('document.addEventListener(\'focusout\', syncViewportHeight, true)') &&
    page.includes("setAttribute('data-keyboard-open', 'true')") &&
    page.includes("removeAttribute('data-keyboard-open')") &&
    page.includes('document.removeEventListener(\'focusin\', syncViewportHeight, true)')],
  ['Mobile bottom actions hide while the virtual keyboard is open',
    css.includes('.native-app-shell[data-keyboard-open="true"] .bottom-action-bar') &&
    css.includes('display: none !important;')],
  ['Eligibility cards and fields keep 24px separation',
    css.includes('.native-app-shell .wizard-step-container .native-field,') &&
    css.includes('margin-bottom: 24px;')],
  ['Library tags, quotes, frames, highlights, tables and links use native blue/ink tokens',
    css.includes('.guide-reader-page a,') &&
    css.includes('[class*="tag"]') &&
    css.includes('[class*="quote"]') &&
    css.includes('[class*="frame"]') &&
    css.includes('background: rgba(0, 88, 221, 0.15) !important;') &&
    css.includes('color: var(--ink) !important;') &&
    css.includes('.native-app-shell .native-library-page .guide-icon-wrap.is-read') &&
    css.includes('--success: var(--brand-blue);')],
  ['Preparation reminder retains the neutral blue calendar icon treatment',
    css.includes('.native-preparation-reminder .list-icon') &&
    css.includes('background: var(--accent-soft);') &&
    css.includes('color: var(--brand-blue);')],
  ['Profile and AI Assistant legacy privacy notices remain removed without deleting assistant trust guidance',
    !page.includes('native-profile-privacy') &&
    !assistant.includes('dv-assistant-privacy') &&
    assistant.includes('dv-assistant-trust')],
  ['Phase 14 smoke suite is included in the production build',
    packageJson.scripts.build.includes('npm run test:phase14-final') &&
    packageJson.scripts['test:phase14-final'] === 'node scripts/phase14-tma-webview-ui-smoke-test.mjs'],
];

let failed = 0;
for (const [label, passed] of checks) {
  console.log((passed ? 'PASS ' : 'FAIL ') + label);
  if (!passed) failed += 1;
}
console.log((checks.length - failed) + '/' + checks.length + ' Phase 14 TMA WebView UI checks passed.');
if (failed) process.exit(1);
