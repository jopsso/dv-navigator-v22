import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getChecklistProgress, normalizeChecklistIds, restoreChecklistId, toggleChecklistId } from '../lib/checklist-progress.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const page = read('app/page.js');
const hook = read('app/hooks/use-checklist-progress.js');
const card = read('app/components/PersonalJourneyCard.js');
const e2e = read('e2e/journey.spec.mjs');
const pkg = JSON.parse(read('package.json'));

assert.deepEqual(normalizeChecklistIds(['photo', '', 'photo', null, 'family']), ['photo', 'family']);
assert.deepEqual(toggleChecklistId(['photo'], 'family'), ['photo', 'family']);
assert.deepEqual(toggleChecklistId(['photo', 'family'], 'photo'), ['family']);
assert.deepEqual(restoreChecklistId(['photo', 'family'], 'photo', false), ['family']);
assert.deepEqual(restoreChecklistId(['family'], 'photo', true), ['family', 'photo']);
assert.deepEqual(toggleChecklistId(['photo'], ''), ['photo']);

const progress = getChecklistProgress(
  [{ id: 'eligibility' }, { id: 'photo' }, { id: 'family' }],
  ['photo', 'unknown', 'photo'],
);
assert.deepEqual(progress, { completed: 1, total: 3, percent: 33 });
assert.deepEqual(getChecklistProgress([], ['unknown']), { completed: 0, total: 0, percent: 0 });

assert.match(hook, /savingRef\.current\.has\(taskId\)/, 'Repeated toggles of the same task must be blocked while saving.');
assert.match(hook, /restoreChecklistId\(checkedRef\.current, taskId, wasChecked\)/, 'Failed writes must roll back only the affected task.');
assert.match(hook, /generation === generationRef\.current/, 'An older request must not overwrite a checklist loaded for another account.');
assert.match(page, /useChecklistProgress\(\)/, 'Both preparation and Winner Center must use the shared progress hook.');
assert.match(page, /preparationChecklist\.toggle\(/, 'Preparation updates must use the shared persistence path.');
assert.match(page, /winnerChecklistState\.toggle\(/, 'Winner Center updates must use the shared persistence path.');
assert.match(page, /PersonalJourneyCard/, 'The main dashboard and the preparation route must share the journey card.');
assert.match(card, /role="progressbar"/, 'Journey progress must expose accessible progress semantics.');
assert.match(card, /aria-valuenow=\{progress\}/, 'Journey progress must expose its numeric value.');
assert.match(page, /disabled=\{savingTaskIds\.includes\(task\.id\)\}/, 'Preparation checkboxes must show an in-flight state.');
assert.match(page, /winnerSavingTaskIds\.includes\(task\.id\)/, 'Winner checkboxes must show an in-flight state.');
assert.match(e2e, /preparation plan updates journey progress/, 'A browser test must verify checklist interaction and progress.');
assert.equal(pkg.scripts['test:stage6-journey'], 'node scripts/stage6-journey-smoke-test.mjs');
assert.ok(pkg.scripts.build.includes('npm run test:stage6-journey'));

console.log('All Stage 6 journey checks passed.');
