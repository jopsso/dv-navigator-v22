import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (path) => fs.readFileSync(path, 'utf8');
const preparation = read('app/preparation/page.js');
const shell = read('app/components/NativeShell.js');
const css = read('app/design-system.css');
const e2e = read('e2e/navigation.spec.mjs');
const packageJson = JSON.parse(read('package.json'));

const actionBarRoutes = shell.match(/className=\{'content-wrap ' \+ \(\[([^\]]+)\]\.includes\(currentRoute\)/);
assert.ok(actionBarRoutes, 'NativeShell action-bar routes must remain explicit');

const checks = [
  ['Preparation no longer renders a redundant bottom action bar or a home button',
    !preparation.includes('bottom-action-bar') &&
    !preparation.includes('На главную')],
  ['Preparation keeps the live PersonalJourneyCard and checklist persistence hook',
    preparation.includes('useChecklistProgress') &&
    preparation.includes('preparationChecklist.toggle') &&
    preparation.includes('PersonalJourneyCard') &&
    preparation.includes('buildPreparationJourney')],
  ['Preparation is no longer assigned fixed-action-bar bottom clearance',
    !actionBarRoutes[1].includes("'preparation'") &&
    actionBarRoutes[1].includes("'eligibility'")],
  ['Checklist rows keep real, accessible checkboxes connected to task labels and details',
    preparation.includes('type="checkbox"') &&
    preparation.includes('checked={isChecked}') &&
    preparation.includes('onChange={() => toggleTask(task.id)}') &&
    preparation.includes('aria-label={task.title}') &&
    preparation.includes("aria-describedby={task.id + '-detail'}")],
  ['Saving and completed task states are represented in the row markup',
    preparation.includes("isSaving ? ' saving' : ''") &&
    preparation.includes("isChecked ? ' checked' : ''") &&
    preparation.includes("aria-busy={isSaving ? 'true' : undefined}")],
  ['Task tags are inside the flexible text column rather than a third grid column',
    /<span className="native-check-copy">[\s\S]*?<span className="native-task-tag">/.test(preparation)],
  ['Preparation copy and the Winner Center card use min-width-safe text wrappers',
    preparation.includes('native-preparation-winner-layout') &&
    preparation.includes('native-preparation-winner-copy')],
  ['The checklist uses large circular checkbox controls and preserves keyboard focus styles',
    css.includes('.native-preparation-page .native-checkmark') &&
    css.includes('width: 26px;') &&
    css.includes('height: 26px;') &&
    css.includes('border-radius: 50%;') &&
    css.includes('.native-check-row > input:focus-visible + .native-checkmark')],
  ['Completed tasks use a line-through state and a reduced visual emphasis',
    css.includes('.native-check-row.checked .native-check-copy > strong') &&
    css.includes('text-decoration: line-through;') &&
    css.includes('.native-check-row.checked .native-check-copy') &&
    css.includes('opacity: .62;')],
  ['Text wrappers use normal word breaking and flex min-width protections',
    css.includes('flex: 1 1 auto;') &&
    css.includes('min-width: 0;') &&
    css.includes('overflow-wrap: break-word;') &&
    css.includes('word-break: normal;')],
  ['Preparation content no longer reserves space for a fixed wizard action bar',
    css.includes('.native-preparation-page {') &&
    css.includes('padding-bottom: 0;') &&
    css.includes('.native-preparation-page .wizard-step-container') &&
    css.includes('padding-bottom: 0 !important;')],
  ['Reduced-motion preferences disable checklist animations',
    css.includes('@media (prefers-reduced-motion: reduce)') &&
    css.includes('.native-preparation-page .native-checkmark') &&
    css.includes('transition: none !important;')],
  ['Chromium covers 320px wrapping, circular checkboxes, completion state and dock clearance',
    e2e.includes('Preparation removes the redundant home action') &&
    e2e.includes('titleWordRectCounts') &&
    e2e.includes("toHaveCSS('text-decoration-line', 'line-through')")],
  ['The preparation UI smoke suite runs as part of production builds',
    packageJson.scripts.build.includes('npm run test:preparation-ui') &&
    packageJson.scripts['test:preparation-ui'] === 'node scripts/preparation-page-smoke-test.mjs'],
];

let failed = 0;
for (const [label, passed] of checks) {
  console.log((passed ? 'PASS ' : 'FAIL ') + label);
  if (!passed) failed += 1;
}
console.log((checks.length - failed) + '/' + checks.length + ' preparation page checks passed.');
if (failed) process.exit(1);
