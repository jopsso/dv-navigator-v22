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

assert.match(rootPage, /className="library-open-guide"/, 'Each library card must have a standalone reader link');
assert.ok(rootPage.includes("href={'/library/' + encodeURIComponent(guide.id)}"), 'Reader link must use the guide ID');
assert.doesNotMatch(rootPage, /<details className="library-guide-details"/, 'Inline expandable guide content must be removed');
assert.match(rootPage, /new URLSearchParams\(window\.location\.search\)/, 'Reader back-links must restore the requested hub');
assert.match(rootPage, /requestedSection === 'library'/, 'The library return route must open the library section');
assert.match(rootPage, /dv-navigator-library-position-/, 'The library hub must read saved reader progress');
assert.match(rootPage, /Продолжить чтение/, 'Cards with saved progress must offer continue reading');

assert.match(readerPage, /useParams\(\)/, 'Reader route must resolve the guide ID from the URL');
assert.match(readerPage, /fetch\('\/api\/premium\/library'/, 'Reader must load content from the protected API');
assert.match(readerPage, /Authorization: `Bearer \$\{token\}`/, 'Reader must send the authenticated Supabase session');
assert.match(readerPage, /refreshSession\(\)/, 'Reader must refresh expired sessions and retry once');
assert.match(readerPage, /status === 'locked'/, 'Reader must show a paywall for users without Premium');
assert.match(readerPage, /status === 'auth'/, 'Reader must explain Telegram sign-in requirements');
assert.match(readerPage, /setFontSize/, 'Reader must expose font-size controls');
assert.match(readerPage, /16 && storedSize <= 24/, 'Reader font size must be bounded to 16–24 px');
assert.match(readerPage, /guide-reader-toc/, 'Reader must have a navigable table of contents');
assert.match(readerPage, /scrollIntoView/, 'Table of contents must navigate to chapters');
assert.match(readerPage, /BOOKMARKS_KEY/, 'Reader must persist bookmarks locally');
assert.match(readerPage, /POSITION_PREFIX/, 'Reader must save and restore the last reading position');
assert.match(readerPage, /guide-reader-sources-panel/, 'Reader must display official source links');
assert.match(readerPage, /markAsRead/, 'Reader must support marking a guide as read');

assert.match(styles, /DV_LIBRARY_READER_V1/, 'Standalone reader styles must be present');
assert.match(styles, /\.guide-reader-toolbar/, 'Reader must have a visible toolbar');
assert.match(styles, /\.guide-reader-chapter p/, 'Long-form paragraphs must use selected font size');
assert.match(styles, /\.library-open-guide/, 'Library reader links must have a visible tap target');
assert.match(styles, /@media \(max-width: 600px\)/, 'Reader must have a mobile-specific layout');

assert.equal(content.PREMIUM_GUIDES.length, 4, 'All four existing Premium guides must remain intact');
assert.deepEqual(content.PREMIUM_GUIDES.map((guide) => guide.id), ['documents', 'ds260', 'interview', 'medical']);
assert.match(apiRoute, /deriveDvAccess/, 'The protected API must retain server-side entitlement checks');
assert.match(apiRoute, /if \(!access\.premium\)/, 'The API must deny non-Premium users before returning guide content');

console.log('PASS: cards navigate to separate pages; inline expansion is removed');
console.log('PASS: back navigation returns to the library or Premium section');
console.log('PASS: Telegram session refresh and server-side Premium protection are retained');
console.log('PASS: font controls, table of contents, bookmarks and reading progress are retained');
console.log('PASS: responsive reader styles and all four Premium guides are present');
console.log('All Premium Library Reader checks passed.');
