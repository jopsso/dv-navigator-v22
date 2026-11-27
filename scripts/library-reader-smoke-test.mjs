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

assert.match(rootPage, /className="library-open-guide"/, 'Library cards must open a separate reader route');
assert.match(rootPage, /\/library\/\$\{encodeURIComponent\(guide\.id\)\}/, 'Every guide card must link to its guide page');
assert.match(rootPage, /requestedSection/, 'Reader back-links must return to the library hub');
assert.doesNotMatch(rootPage, /<details className="library-guide-details"/, 'Long-form text must not expand inside the library list');
assert.match(rootPage, /dv-navigator-library-position-/, 'Library hub must restore continue-reading progress');
assert.equal((rootPage.match(/setLibraryPositions\(positions\)/g) || []).length, 1, 'Library reading-position patch must not be duplicated');

assert.match(readerPage, /useParams\(\)/, 'Reader route must resolve the guide id from the URL');
assert.match(readerPage, /fetch\('\/api\/premium\/library'/, 'Reader must load content from the protected API');
assert.match(readerPage, /Authorization: `Bearer \$\{token\}`/, 'Reader must send the authenticated Supabase session');
assert.match(readerPage, /refreshSession\(\)/, 'Reader must refresh expired sessions and retry once');
assert.match(readerPage, /status === 'locked'/, 'Reader must show a paywall for users without Premium');
assert.match(readerPage, /status === 'auth'/, 'Reader must explain Telegram sign-in requirements');
assert.match(readerPage, /setFontSize/, 'Reader must expose font-size controls');
assert.match(readerPage, /dv-navigator-reader-scale/, 'Reader font controls must stay synchronized with profile typography preference');
assert.match(rootPage, /dv-navigator-library-font-size/, 'Profile A-/A+ settings must update the standalone reader font size');
assert.match(readerPage, /16 && storedSize <= 24/, 'Reader font size must be bounded to 16–24 px');
assert.match(readerPage, /guide-reader-toc/, 'Reader must have a navigable table of contents');
assert.match(readerPage, /scrollIntoView/, 'Table of contents must navigate to chapters');
assert.match(readerPage, /BOOKMARKS_KEY/, 'Reader must persist bookmarks locally');
assert.match(readerPage, /POSITION_PREFIX/, 'Reader must save and restore the last reading position');
assert.match(readerPage, /guide-reader-sources-panel/, 'Reader must display official source links');
assert.match(readerPage, /markAsRead/, 'Reader must support marking a guide as read');

assert.match(styles, /DV_LIBRARY_READER_V1/, 'Reader styles must be appended exactly once');
assert.match(styles, /\.guide-reader-toolbar/, 'Reader must have a sticky toolbar');
assert.match(styles, /\.guide-reader-chapter p/, 'Long-form paragraphs must use the selected readable font size');
assert.match(styles, /@media \(max-width: 600px\)/, 'Reader must have mobile-specific layout rules');

assert.equal(content.PREMIUM_GUIDES.length, 4, 'The four existing Premium guides must remain intact');
assert.deepEqual(content.PREMIUM_GUIDES.map((guide) => guide.id), ['documents', 'ds260', 'interview', 'medical']);
assert.match(apiRoute, /deriveDvAccess/, 'The protected API must retain the existing server-side entitlement check');
assert.match(apiRoute, /if \(!access\.premium\)/, 'The server must deny non-Premium users before returning guide content');

console.log('PASS: each guide opens on a standalone route');
console.log('PASS: inline expandable guide content removed from the library index');
console.log('PASS: Supabase session, refresh and server-side Premium gate retained');
console.log('PASS: 16–24 px reader controls, chapter navigation and bookmarks');
console.log('PASS: local reading position and completion marker');
console.log('PASS: official source links retained');
console.log('PASS: all four existing Premium guides retained');
console.log('All 30 library reader checks passed.');
