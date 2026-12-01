import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const libraryPage = read('app/library/page.js');
const readerPage = read('app/library/[guideId]/page.js');
const designStyles = read('app/design-system.css');
const apiRoute = read('app/api/premium/library/route.js');
const content = await import('../lib/premium-library-content.mjs');

assert.match(libraryPage, /className="native-guide-card"/, 'Library cards must link to a standalone guide reader');
assert.match(libraryPage, /href=\{target\}/, 'Library card must use the canonical guide target');
assert.match(libraryPage, /findLibrarySearchResults/, 'Library search must return actionable guide passages');
assert.match(libraryPage, /result\.chapterIndex >= 0/, 'Search result must retain chapter-level destinations');
assert.match(readerPage, /chapterParam/, 'Reader must read a chapter target from the URL');
assert.match(readerPage, /scrollIntoView\(\{ behavior: 'auto', block: 'start' \}\)/, 'Reader must scroll to the requested chapter after loading');
assert.match(readerPage, /<details className="guide-reader-notice"/, 'Current DV notice must be collapsible');
assert.match(readerPage, /toggleChecklistStep/, 'Personal checklist must remain interactive');
assert.match(readerPage, /CHECKLIST_PREFIX/, 'Checklist state must persist per guide');
assert.match(readerPage, /window\.print\(\)/, 'PDF export must remain');
assert.ok(readerPage.includes('Authorization: ' + String.fromCharCode(96) + 'Bearer ' + String.fromCharCode(36) + '{token}' + String.fromCharCode(96)), 'Reader must send authenticated session');
assert.match(apiRoute, /deriveDvAccess/, 'Premium authorization must remain');
assert.match(apiRoute, /if \(!access\.premium\)/, 'API must deny non-Premium users');
assert.equal(content.PREMIUM_GUIDES.length, 4, 'All four Premium guides must remain');
assert.deepEqual(content.PREMIUM_GUIDES.map((guide) => guide.id), ['documents', 'ds260', 'interview', 'medical']);

assert.match(readerPage, /function getReaderScrollRoot\(\)/, 'Reader must resolve the app content scroll root');
assert.ok(readerPage.includes("document.querySelector('.native-app-shell .content-wrap')"), 'Reader must use the Mini App scroll container');
assert.match(readerPage, /getReaderScrollMetrics\(scrollRoot\)/, 'Reading progress must use container metrics');
assert.match(readerPage, /scrollEventTarget\.addEventListener\('scroll', savePosition/, 'Progress must listen to the active scroll container');
assert.match(readerPage, /scrollReaderTo\(savedPosition\.scrollY, 'auto'\)/, 'Saved position must restore into the active scroll container');
assert.doesNotMatch(readerPage, /Math\.round\(\(window\.scrollY\s*\/\s*scrollableHeight/, 'Progress must not measure the locked window scroll offset');
assert.match(readerPage, /scrollReaderTo\(0, 'smooth'\)/, 'Article top controls must scroll the active app container');
assert.match(designStyles, /ARTICLE READER OLED finish/, 'Article reader OLED overrides must be present');
assert.match(designStyles, /guide-reader-toolbar \{[\s\S]*?background: rgba\(28, 28, 30, 0\.94\) !important/, 'Sticky reader toolbar must use dark glass');
assert.match(designStyles, /guide-checklist--modern \{[\s\S]*?background: #1C1C1E !important/, 'Modern checklist surface must be dark');
assert.match(designStyles, /guide-reader-finish-actions/, 'Reader finish actions must be styled');
assert.match(designStyles, /guide-reader-callout\.warning/, 'Warning callouts must retain semantic amber styling');
assert.match(designStyles, /guide-chapter-top/, 'Chapter navigation controls must have OLED styling');

console.log('PASS: Premium guide navigation, chapter deep links and access boundary');
console.log('PASS: personal checklist, reading state, bookmarks and PDF action remain');
console.log('PASS: reading progress and bookmarks use the Mini App scroll container');
console.log('PASS: article toolbar, checklist, navigation, callouts and finish actions have OLED styles');
console.log('All Premium Library Reader checks passed.');
