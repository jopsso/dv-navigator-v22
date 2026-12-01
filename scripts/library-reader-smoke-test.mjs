import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const rootPage = read('app/page.js');
const readerPage = read('app/library/[guideId]/page.js');
const styles = read('app/globals.css');
const designStyles = read('app/design-system.css');
const apiRoute = read('app/api/premium/library/route.js');
const content = await import('../lib/premium-library-content.mjs');

assert.match(rootPage, /className="library-open-guide"/, 'Cards must link to standalone reader');
assert.ok(rootPage.includes("href={'/library/' + encodeURIComponent(guide.id)}"), 'Reader link must use guide ID');
assert.doesNotMatch(rootPage, /<details className="library-guide-details"/, 'Inline guide expansion must stay removed');
assert.match(rootPage, /buildLibrarySearchGroups/, 'Search must normalize and expand common terms');
assert.match(rootPage, /findLibrarySearchResults/, 'Search must return actionable passage-level results');
assert.match(rootPage, /part\.paragraphs/, 'Search must index each guide chapter');
assert.ok(rootPage.includes("'?chapter=' + result.chapterIndex"), 'Search result must link to the matching chapter');
assert.match(readerPage, /chapterParam/, 'Reader must read a chapter target from the URL');
assert.match(readerPage, /scrollIntoView\(\{ behavior: 'auto', block: 'start' \}\)/, 'Reader must scroll to target chapter after loading');
assert.match(rootPage, /<details className="library-current-notice"/, 'Library DV notice must be collapsed by default');
assert.match(readerPage, /<details className="guide-reader-notice"/, 'Reader DV notice must be collapsible');
assert.match(styles, /DV_LIBRARY_SMART_SEARCH_NOTICE_V1/, 'Smart search and notice styles must be present');
assert.match(styles, /\.library-search-result/, 'Search result cards must be actionable');
assert.match(styles, /\.library-current-notice\[open\]/, 'Notice open state must be styled');
assert.match(readerPage, /toggleChecklistStep/, 'Personal checklist must remain');
assert.match(readerPage, /CHECKLIST_PREFIX/, 'Checklist must persist per guide');
assert.match(readerPage, /window\.print\(\)/, 'PDF export must remain');
assert.match(readerPage, /Authorization: `Bearer \$\{token\}`/, 'Reader must send authenticated session');
assert.match(apiRoute, /deriveDvAccess/, 'Premium authorization must remain');
assert.match(apiRoute, /if \(!access\.premium\)/, 'API must deny non-Premium users');
assert.equal(content.PREMIUM_GUIDES.length, 4, 'All four Premium guides must remain');
assert.deepEqual(content.PREMIUM_GUIDES.map((guide) => guide.id), ['documents', 'ds260', 'interview', 'medical']);

console.log('PASS: synonym-aware full-text search across guide chapters');
console.log('PASS: search results open the matching reader chapter');
console.log('PASS: DV notice is compact by default and expandable');
console.log('PASS: checklist, PDF export and Premium authorization remain intact');
console.log('All Smart Library Search and Notice checks passed.');


assert.ok(readerPage.includes("function getReaderScrollRoot()"), 'Reader must resolve the app content scroll root');
assert.ok(readerPage.includes("document.querySelector('.native-app-shell .content-wrap')"), 'Reader must use the Mini App scroll container');
assert.ok(readerPage.includes('getReaderScrollMetrics(scrollRoot)'), 'Reading progress must use the scroll container metrics');
assert.ok(readerPage.includes("scrollEventTarget.addEventListener('scroll', savePosition"), 'Reading progress must listen to the active scroll container');
assert.ok(readerPage.includes("scrollReaderTo(savedPosition.scrollY, 'auto')"), 'Saved position must restore into the active scroll container');
assert.ok(!readerPage.includes('const currentProgress = Math.max(0, Math.min(100, Math.round((window.scrollY'), 'Reader progress must not use window.scrollY');
assert.ok(!readerPage.includes("onClick={() => window.scrollTo({ top: 0"), 'Chapter top control must use the active scroll container');
assert.ok(designStyles.includes('ARTICLE READER OLED finish'), 'Article reader OLED coverage must be included');
assert.ok(designStyles.includes('guide-reader-toolbar {'), 'Reader toolbar styles must exist in the loaded design system');
assert.ok(designStyles.includes('guide-checklist--modern {'), 'Modern reader checklist styles must exist');
assert.ok(designStyles.includes('guide-reader-finish-actions'), 'Reader finish controls must exist');
assert.ok(designStyles.includes('guide-reader-callout.warning'), 'Warning callouts must retain a distinct dark warning color');
console.log('PASS: reader progress and bookmarks use the Mini App scroll container');
console.log('PASS: article toolbar, checklist, navigation, callouts and finish actions have OLED styles');
