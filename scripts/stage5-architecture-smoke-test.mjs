import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SECTION_IDS, SECTION_LABELS } from '../lib/section-navigation.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const page = read('app/page.js');
const ui = read('app/components/AppUi.js');
const journeyCard = read('app/components/PersonalJourneyCard.js');
const hook = read('app/hooks/use-section-navigation.js');
const search = read('lib/library-search.mjs');
const pkg = JSON.parse(read('package.json'));

const checks = [
  ['Main page imports reusable UI components', page.includes("from './components/AppUi'")],
  ['Icon, SectionHeader and AccessGate are exported from their module', ui.includes('export function Icon') && ui.includes('export function SectionHeader') && ui.includes('export function AccessGate')],
  ['Main page no longer owns the shared SVG icon map', !page.includes('const iconPaths = {')],
  ['Dashboard journey card is extracted as a reusable component', page.includes('<PersonalJourneyCard journey={personalJourney}') && journeyCard.includes('home-focus-card')],
  ['Dashboard journey card is extracted as a reusable component', page.includes('<PersonalJourneyCard journey={personalJourney}') && journeyCard.includes('home-focus-card')],
  ['Section URL state is delegated to a custom hook', page.includes('useSectionNavigation()') && hook.includes('export function useSectionNavigation')],
  ['Navigation still handles browser back and forward events', hook.includes("addEventListener('popstate'") && hook.includes("addEventListener('hashchange'")],
  ['Navigation normalizes legacy links to canonical URLs', hook.includes('buildSectionHref(targetSection, window.location.href)')],
  ['All navigable sections have a display label', SECTION_IDS.every((id) => Boolean(SECTION_LABELS[id]))],
  ['Library search is imported as a pure library module', page.includes("from '../lib/library-search.mjs'")],
  ['Main page no longer contains search synonym tables', !page.includes('const LIBRARY_SEARCH_SYNONYMS = [')],
  ['Library search exposes the tested pure functions', search.includes('export function findLibrarySearchResults') && search.includes('export function normalizeLibrarySearchText')],
  ['E2E runner is available as a package script', pkg.scripts['test:e2e'] === 'playwright test'],
  ['Playwright configuration and browser scenarios exist', read('playwright.config.mjs').includes("testDir: './e2e'") && read('e2e/navigation.spec.mjs').includes('goBack')],
  ['Browser tests run automatically for pull requests and main', read('.github/workflows/e2e.yml').includes('pull_request:') && read('.github/workflows/e2e.yml').includes('branches: [main]')],
  ['CSS remains intact and keeps the mobile navigation styles', read('app/globals.css').includes('.mobile-nav') && read('app/globals.css').includes('@media')],
];

for (const [name, passed] of checks) {
  assert.equal(passed, true, name);
  console.log('PASS ' + name);
}
console.log('All ' + checks.length + ' Stage 5 architecture checks passed.');
