import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CURRENT_DV_NOTICE, PREMIUM_GUIDES } from '../lib/premium-library-content.mjs';
import { getUnlockedGuideIds } from '../lib/dv-library-access.mjs';

const expectedIds = ['photo', 'eligibility', 'entry-rules', 'anti-scam', 'documents', 'ds260', 'interview', 'medical'];
assert.equal(PREMIUM_GUIDES.length, 8, 'The current Library must publish all eight active guides');
assert.deepEqual(PREMIUM_GUIDES.map((guide) => guide.id), expectedIds, 'Guide ids and order must match the current catalogue');
assert.deepEqual(getUnlockedGuideIds('family_season'), expectedIds, 'Family Pro must unlock every guide in the catalogue');
assert.deepEqual(getUnlockedGuideIds('free', true), expectedIds, 'Admin must unlock every guide in the catalogue');

const entitlementsSource = fs.readFileSync(new URL('../app/api/me/entitlements/route.js', import.meta.url), 'utf8');
const libraryRouteSource = fs.readFileSync(new URL('../app/api/library/guides/route.js', import.meta.url), 'utf8');
assert.match(entitlementsSource, /const unlockedGuides = getUnlockedGuideIds\(planId, isAdmin\)/);
assert.match(libraryRouteSource, /getGuideCatalogForPlan\(PREMIUM_GUIDES, planId, isAdmin\)/);

assert.ok(CURRENT_DV_NOTICE.sourceUrl.startsWith('https://travel.state.gov/'), 'The notice must link to the State Department');
assert.match(CURRENT_DV_NOTICE.date, /4 декабря 2026 года/, 'The visible notice date must match the content review date');
assert.match(CURRENT_DV_NOTICE.text, /приостановило выдачу всех Diversity Visa/, 'The notice must preserve the current DV issuance update');

for (const guide of PREMIUM_GUIDES) {
  assert.ok(typeof guide.title === 'string' && guide.title.length > 15, `${guide.id}: title is missing`);
  assert.ok(typeof guide.summary === 'string' && guide.summary.length > 40, `${guide.id}: summary is missing`);
  assert.ok(Number.isFinite(guide.readingMinutes) && guide.readingMinutes >= 5, `${guide.id}: reading estimate is missing`);
  assert.ok(Array.isArray(guide.sections) && guide.sections.length >= 3, `${guide.id}: guide sections are missing`);
  assert.ok(Array.isArray(guide.sources) && guide.sources.length >= 2, `${guide.id}: official source links are missing`);

  for (const section of guide.sections) {
    assert.ok(typeof section.heading === 'string' && section.heading.length > 5, `${guide.id}: section heading is missing`);
    assert.ok(Array.isArray(section.paragraphs) && section.paragraphs.length > 0, `${guide.id}: section explanation is missing`);
    for (const paragraph of section.paragraphs) {
      assert.ok(typeof paragraph === 'string' && paragraph.length > 30, `${guide.id}: section paragraph is unexpectedly short`);
    }
    if (section.note) assert.ok(['warning', 'info'].includes(section.note.tone), `${guide.id}: note tone is invalid`);
  }

  for (const source of guide.sources) {
    const url = new URL(source.url);
    assert.equal(url.protocol, 'https:', `${guide.id}: source must use HTTPS`);
    const hostname = url.hostname.toLowerCase();
    const officialGovernmentHost = hostname === 'gov' || hostname.endsWith('.gov');
    const officialOnetHost = hostname === 'onetonline.org' || hostname.endsWith('.onetonline.org');
    assert.ok(officialGovernmentHost || officialOnetHost, `${guide.id}: non-official source ${hostname}`);
  }
}

const pageSource = fs.readFileSync(new URL('../app/library/page.js', import.meta.url), 'utf8');
const readerSource = fs.readFileSync(new URL('../app/library/[guideId]/page.js', import.meta.url), 'utf8');
const routeSource = fs.readFileSync(new URL('../app/api/premium/library/route.js', import.meta.url), 'utf8');
const cssSource = fs.readFileSync(new URL('../app/design-system.css', import.meta.url), 'utf8');

assert.match(pageSource, /premiumLibraryNotice/, 'The catalogue must render the remotely loaded official notice');
assert.match(pageSource, /libraryReadIds/, 'The catalogue must preserve reading markers');
assert.match(readerSource, /guide-reader-article/, 'The dedicated reader route must render long-form content');
assert.match(routeSource, /deriveDvAccess/, 'The API route must enforce server-side entitlement checks');
assert.match(routeSource, /CURRENT_DV_NOTICE/, 'The API route must return the current official notice');
assert.match(cssSource, /\.guide-reader-article/, 'Reader article styles must exist');
assert.match(cssSource, /\.guide-reader-chapter p/, 'Reader paragraph typography styles must exist');

console.log('Premium Library smoke tests passed: all eight current guides, official notice, source links, reader route and entitlement gate.');
