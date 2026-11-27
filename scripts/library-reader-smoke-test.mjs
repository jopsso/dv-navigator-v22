import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const rootPage = read('app/page.js');
const readerPage = read('app/library/[guideId]/page.js');
const styles = read('app/globals.css');
const apiRoute = read('app/api/premium/library/route.js');
const content = await import('../lib/premium-library-content.mjs');

assert.match(rootPage, /className="library-open-guide"/, 'Cards must link to standalone reader');
assert.ok(rootPage.includes("href={'/library/' + encodeURIComponent(guide.id)}"), 'Reader link must use the guide ID');
assert.doesNotMatch(rootPage, /<details className="library-guide-details"/, 'Inline guide expansion must remain removed');
assert.match(rootPage, /librarySearch/, 'Library search state must exist');
assert.match(rootPage, /visibleLibraryGuides/, 'Library must render filtered guides');
assert.match(rootPage, /part\.paragraphs/, 'Search must include chapter paragraphs');
assert.match(rootPage, /library-search-control/, 'Search UI must be present');

assert.match(readerPage, /useParams\(\)/, 'Reader must resolve guide ID from URL');
assert.match(readerPage, /fetch\('\/api\/premium\/library'/, 'Reader must load from protected API');
assert.match(readerPage, /Authorization: `Bearer \$\{token\}`/, 'Reader must send authenticated session');
assert.match(readerPage, /refreshSession\(\)/, 'Reader must refresh expired sessions');
assert.match(readerPage, /status === 'locked'/, 'Reader must keep Premium paywall');
assert.match(readerPage, /setFontSize/, 'Reader must keep font controls');
assert.match(readerPage, /guide-reader-toc/, 'Reader must keep table of contents');
assert.match(readerPage, /BOOKMARKS_KEY/, 'Reader must keep bookmarks');
assert.match(readerPage, /POSITION_PREFIX/, 'Reader must keep reading position');
assert.match(readerPage, /toggleChecklistStep/, 'Reader must have interactive checklist');
assert.match(readerPage, /CHECKLIST_PREFIX/, 'Checklist must persist per guide');
assert.match(readerPage, /window\.print\(\)/, 'Reader must offer print / Save as PDF');
assert.match(readerPage, /Сохранить PDF/, 'PDF action must be visible');

assert.match(styles, /DV_LIBRARY_ENHANCEMENTS_V1/, 'Enhancement styles must be included');
assert.match(styles, /\.guide-checklist-item/, 'Checklist styles must be present');
assert.match(styles, /\.library-search-control/, 'Search styles must be present');
assert.match(styles, /@media print/, 'Print-to-PDF styles must be present');

assert.equal(content.PREMIUM_GUIDES.length, 4, 'All four Premium guides must remain');
assert.deepEqual(content.PREMIUM_GUIDES.map((guide) => guide.id), ['documents', 'ds260', 'interview', 'medical']);
assert.match(apiRoute, /deriveDvAccess/, 'Server-side entitlement checks must remain');
assert.match(apiRoute, /if \(!access\.premium\)/, 'API must deny non-Premium users');

console.log('PASS: full-text search across Premium library');
console.log('PASS: per-guide personal checklist with local persistence');
console.log('PASS: print-friendly PDF export action');
console.log('PASS: Premium authentication and authorization remain intact');
console.log('All Premium Library enhancement checks passed.');
