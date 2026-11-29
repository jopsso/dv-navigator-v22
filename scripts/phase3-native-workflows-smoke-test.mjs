import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync('app/page.js', 'utf8');
const css = readFileSync('app/design-system.css', 'utf8');
const documentComponent = readFileSync('app/components/DocumentReadinessChecker.js', 'utf8');
const journeyE2E = readFileSync('e2e/journey.spec.mjs', 'utf8');

const checks = [
  ['Preparation uses a dedicated native grouped-list layout', page.includes('native-preparation-layout') && page.includes('native-preparation-card') && page.includes('native-checklist-group')],
  ['Preparation preserves the shared checklist hook and persistence handler', page.includes('useChecklistProgress()') && page.includes('preparationChecklist.toggle(taskId, persist)')],
  ['Preparation still exposes an accessible numeric progress bar', page.includes('aria-label="Прогресс подготовки"') && page.includes('aria-valuenow={Math.round((checkedTasks.length / tasks.length) * 100)}')],
  ['Preparation checkboxes keep the real disabled-while-saving state', page.includes('disabled={savingTaskIds.includes(task.id)}') && page.includes('onChange={() => toggleTask(task.id)}')],
  ['Preparation distinguishes automatic cloud sync from guest-only session state', page.includes('Отметки автоматически сохраняются в облачном профиле') && page.includes('Без входа отметки действуют только в этой сессии')],
  ['Preparation does not introduce a fake manual save or sync action', !page.includes('onClick={savePreparation}') && !page.includes('Сохранить все отметки')],
  ['Winner Center uses accessible native segmented tabs', page.includes('winner-tabs native-segmented-control') && page.includes('role="tablist"') && page.includes('aria-selected={winnerTab === item.id}') && page.includes('aria-controls={`winner-panel-${item.id}`}')],
  ['Winner panels are associated with their active tab', page.includes('id="winner-panel-overview"') && page.includes('id={`winner-panel-${winnerTab}`}') && page.includes('aria-labelledby=')],
  ['Winner Center preserves its Winner Plus access gate before rendering tabs', page.includes('!hasWinnerPlusAccess ? <AccessGate tierLabel="WINNER PLUS"') && page.indexOf('!hasWinnerPlusAccess ? <AccessGate tierLabel="WINNER PLUS"') < page.indexOf('winner-tabs native-segmented-control')],
  ['Winner checklist preserves its existing Supabase-backed toggle handler', page.includes('winnerChecklistState.toggle(taskKey, async (isChecked) =>') && page.includes("supabase.from('dv_winner_checklist_items')")],
  ['Documents use exactly one visual-only native wrapper around the existing component', (() => { const start = page.indexOf("{section === 'documents'"); const end = page.indexOf("{section === 'assistant'", start); const block = page.slice(start, end); return (block.match(/className="native-document-wrapper"/g) || []).length === 1 && block.includes('<DocumentReadinessChecker cycle={winnerProfile.cycle'); })()],
  ['Document local file parsing, signature/size checks and cycle-scoped checklist remain untouched', documentComponent.includes('inspectDocumentFile(file)') && documentComponent.includes('DV_DOCUMENT_MAX_BYTES') && documentComponent.includes('dv-document-checklist:${userId}:${cycle}') && documentComponent.includes('window.localStorage.setItem(storageKey, JSON.stringify(checked))')],
  ['Document component does not upload selected files to an API', !documentComponent.includes('fetch(') && !documentComponent.includes('XMLHttpRequest')],
  ['All Phase 3 native styles are scoped to the affected sections', ['.native-preparation-layout','.native-checklist-group','.winner-tabs.native-segmented-control','.native-document-wrapper .document-checker-card','.native-document-wrapper .document-checklist-item'].every(selector => css.includes(selector))],
  ['Reduced-motion and mobile responsive rules are provided', css.includes('@media (max-width:760px)') && css.includes('@media (prefers-reduced-motion:reduce)')],
  ['Chromium E2E covers preparation sync guidance, Winner access gate and document wrapper', journeyE2E.includes('.native-checklist-group') && journeyE2E.includes('.winner-tabs') && journeyE2E.includes('.native-document-wrapper')],
  ['Original page routes and all primary app sections remain', ['home','tools','eligibility','photo','documents','assistant','preparation','winner','library','premium','news','profile'].every(route => page.includes("section === '" + route + "'"))],
];

for (const [name, passed] of checks) {
  assert.equal(passed, true, name);
  console.log('PASS ' + name);
}

let depth = 0;
for (const ch of css) {
  if (ch === '{') depth++;
  else if (ch === '}') depth--;
  assert.ok(depth >= 0, 'CSS braces remain correctly nested');
}
assert.equal(depth, 0, 'CSS braces balance');
console.log('All Phase 3 Native workflow checks passed.');
