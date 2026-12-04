import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COUNTRIES } from '../lib/countries.mjs';
import { WINNER_SECTIONS, WINNER_TASK_GROUPS, WINNER_ALL_TASKS, WINNER_STAGE_OPTIONS } from '../lib/winner-center.mjs';
import { getWinnerProgress } from '../lib/winner-progress.mjs';

const winnerCenterModule = readFileSync(new URL('../lib/winner-center.mjs', import.meta.url), 'utf8');
assert.doesNotMatch(winnerCenterModule, /export function getWinnerProgress/, 'progress calculation has one canonical implementation');

assert.equal(WINNER_SECTIONS.length, 6, 'six Winner Center sections exist');
assert.deepEqual(WINNER_SECTIONS.map(item => item.id), ['overview', 'ds260', 'documents', 'medical', 'interview', 'after']);
assert.ok(WINNER_ALL_TASKS.length >= 25, 'checklist has a useful set of tasks');
assert.equal(new Set(WINNER_ALL_TASKS.map(item => item.id)).size, WINNER_ALL_TASKS.length, 'task IDs are unique');
assert.ok(WINNER_STAGE_OPTIONS.some(item => item.value === 'interview_scheduled'));
assert.ok(WINNER_TASK_GROUPS.ds260.sources.some(item => item.url.includes('ceac.state.gov')));
assert.ok(WINNER_TASK_GROUPS.documents.items.some(item => item.id === 'doc_police_certificates'));
assert.ok(WINNER_TASK_GROUPS.medical.items.some(item => item.id === 'medical_find_panel'));
assert.ok(WINNER_TASK_GROUPS.interview.items.some(item => item.id === 'interview_photos'));
assert.ok(WINNER_TASK_GROUPS.after.items.some(item => item.id === 'after_travel_wait'));
assert.equal(getWinnerProgress([], WINNER_ALL_TASKS).completed, 0);
assert.equal(getWinnerProgress(WINNER_ALL_TASKS.map(item => item.id), WINNER_ALL_TASKS).percent, 100);
const partial = getWinnerProgress(['winner_verify_esc', 'ds260_principal'], WINNER_ALL_TASKS);
assert.equal(partial.completed, 2);
assert.ok(partial.percent > 0 && partial.percent < 100);
assert.ok(!WINNER_ALL_TASKS.some(item => /upload your passport|enter your case number|enter your confirmation number/i.test(item.title)));

const winnerPage = readFileSync(new URL('../app/winner/page.js', import.meta.url), 'utf8');
const designSystem = readFileSync(new URL('../app/design-system.css', import.meta.url), 'utf8');
const countryCodes = COUNTRIES.map((country) => country.code);
assert.ok(COUNTRIES.length >= 200, 'country selector uses the shared country/area dictionary');
assert.equal(new Set(countryCodes).size, countryCodes.length, 'country dictionary ISO codes are unique');
assert.ok(COUNTRIES.every((country) => country.code && country.label), 'country options have stable keys and labels');
assert.match(winnerPage, /className="fullscreen-wizard winner-center-panel"/, 'Winner page activates its scoped design system');
assert.match(winnerPage, /Маршрут после отбора/);
assert.doesNotMatch(winnerPage, /Winner Center/);
assert.match(winnerPage, /className="winner-tabs native-segmented-control"/, 'Winner tabs use their scoped segmented-control styles');
assert.match(winnerPage, /className="winner-profile-form"/, 'profile form uses its grid layout contract');
assert.match(winnerPage, /import \{ COUNTRIES \} from '\.\.\/\.\.\/lib\/countries\.mjs'/, 'country dictionary import is wired');
assert.match(winnerPage, /COUNTRIES\.map\(\(country\)/, 'country dropdown is populated from the shared dictionary');
assert.match(winnerPage, /!hasListedInterviewCountry &&/, 'legacy free-text country values remain selectable instead of disappearing');
assert.match(winnerPage, /<h2>\{winnerCurrentGroup\.title\}<\/h2>/, 'workspace heading uses the matching heading rule');
assert.match(designSystem, /\.winner-center-panel \.winner-progress-track > span\s*\{[^}]*background:\s*var\(--success\)/s, 'legacy progress selector still exists as a known source');
assert.match(designSystem, /\.native-app-shell \.winner-center-panel \.winner-progress-track > span\s*\{\s*background: var\(--brand-blue\);/s, 'Winner progress bar overrides legacy green with product blue');
assert.match(designSystem, /\.winner-center-panel \.winner-profile-form\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/s, 'Winner profile form is a single-column grid');
assert.match(designSystem, /\.winner-center-panel \.winner-workspace-heading > :is\(\.section-label, h2, p\)/, 'workspace heading lines have explicit full-width block layout');

const obsoleteWinnerClasses = ["winner-overview-card","winner-next-card","winner-sources-card","winner-profile-card","winner-card-heading","winner-overview-grid","winner-workspace","winner-task-list","winner-task","winner-task-check","winner-task-copy","winner-workspace-footer"];
const winnerClassNames = new Set([...winnerPage.matchAll(/className=["']([^"']+)["']/g)].flatMap((match) => match[1].split(/\s+/)));
for (const className of obsoleteWinnerClasses) {
  assert.ok(!winnerClassNames.has(className), 'obsolete Winner markup is absent: ' + className);
  assert.doesNotMatch(designSystem, new RegExp('\\.' + className + '(?![A-Za-z0-9_-])'), 'obsolete Winner CSS is removed: ' + className);
}
console.log(`Winner Center checks passed (${WINNER_ALL_TASKS.length} tasks, ${WINNER_SECTIONS.length} sections, ${COUNTRIES.length} country/area options).`);
