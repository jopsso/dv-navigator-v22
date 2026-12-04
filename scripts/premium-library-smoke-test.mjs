import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CURRENT_DV_NOTICE, PREMIUM_GUIDES } from '../lib/premium-library-content.mjs';

const expectedIds = ['documents', 'ds260', 'interview', 'medical'];
assert.equal(PREMIUM_GUIDES.length, 4, 'There must be four published Premium guides');
assert.deepEqual(PREMIUM_GUIDES.map((guide) => guide.id), expectedIds, 'Guide order and ids must remain stable');
assert.ok(CURRENT_DV_NOTICE.sourceUrl.startsWith('https://travel.state.gov/'), 'Current notice must link to an official source');
assert.match(CURRENT_DV_NOTICE.text, /приостановлена/i, 'The current DV issuance notice must be visible');
assert.match(CURRENT_DV_NOTICE.date, /27 ноября 2026 года/i, 'Notice review date must be shown');

for (const guide of PREMIUM_GUIDES) {
  assert.ok(guide.title.length > 15, `${guide.id}: title should be descriptive`);
  assert.ok(guide.summary.length > 90, `${guide.id}: summary should explain the value`);
  assert.ok(guide.readingMinutes >= 7, `${guide.id}: should be substantive long-form content`);
  assert.ok(Array.isArray(guide.sections) && guide.sections.length >= 4, `${guide.id}: expected at least four sections`);
  assert.ok(Array.isArray(guide.sources) && guide.sources.length >= 2, `${guide.id}: expected official source links`);
  for (const section of guide.sections) {
    assert.ok(section.heading && section.heading.length > 8, `${guide.id}: section heading missing`);
    assert.ok(Array.isArray(section.paragraphs) && section.paragraphs.length > 0, `${guide.id}: section paragraphs missing`);
    for (const paragraph of section.paragraphs) assert.ok(paragraph.length > 70, `${guide.id}: paragraph unexpectedly short`);
    if (section.note) assert.ok(['warning', 'info'].includes(section.note.tone), `${guide.id}: invalid note tone`);
  }
  for (const source of guide.sources) {
    const url = new URL(source.url);
    assert.equal(url.protocol, 'https:');
    assert.ok(['travel.state.gov', 'ceac.state.gov'].includes(url.hostname), `${guide.id}: non-official source ${url.hostname}`);
  }
}

const documents = PREMIUM_GUIDES.find((guide) => guide.id === 'documents');
const docsText = documents.sections.map((section) => [section.heading, ...section.paragraphs, ...(section.bullets || [])].join(' ')).join(' ');
assert.match(docsText, /16 лет/i, 'Police certificate age threshold must be covered');
assert.match(docsText, /12 месяцев/i, 'Previous-country residence rule must be covered');
assert.match(docsText, /краткая форма не принимается/i, 'Long-form birth certificate warning must be covered');

const ds260 = PREMIUM_GUIDES.find((guide) => guide.id === 'ds260');
const dsText = ds260.sections.map((section) => [section.heading, ...section.paragraphs, ...(section.bullets || [])].join(' ')).join(' ');
assert.match(dsText, /20 минут/i, 'CEAC timeout guidance must be covered');
assert.match(dsText, /Sign and Submit/i, 'Post-submission editing warning must be covered');

const interview = PREMIUM_GUIDES.find((guide) => guide.id === 'interview');
const interviewText = interview.sections.map((section) => [section.heading, ...section.paragraphs, ...(section.bullets || [])].join(' ')).join(' ');
assert.match(interviewText, /две одинаковые цветные фотографии/i, 'Interview photo requirement must be covered');
assert.match(interviewText, /не покупайте невозвратные билеты/i, 'Travel-risk warning must be covered');

const medical = PREMIUM_GUIDES.find((guide) => guide.id === 'medical');
const medicalText = medical.sections.map((section) => [section.heading, ...section.paragraphs, ...(section.bullets || [])].join(' ')).join(' ');
assert.match(medicalText, /panel physician/i, 'Approved physician requirement must be covered');
assert.match(medicalText, /не вскрывайте/i, 'Sealed envelope instruction must be covered');

const pageSource = fs.readFileSync(new URL('../app/library/page.js', import.meta.url), 'utf8');
const readerSource = fs.readFileSync(new URL('../app/library/[guideId]/page.js', import.meta.url), 'utf8');
const routeSource = fs.readFileSync(new URL('../app/api/premium/library/route.js', import.meta.url), 'utf8');
const cssSource = fs.readFileSync(new URL('../app/design-system.css', import.meta.url), 'utf8');
assert.match(pageSource, /CURRENT_DV_NOTICE|premiumLibraryNotice/, 'Library catalogue must display the current notice');
assert.match(pageSource, /libraryReadIds/, 'Library page must preserve reading markers');
assert.match(readerSource, /guide-reader-article|library-reader-section/, 'Dedicated reader route must render long-form guide sections');
assert.match(routeSource, /deriveDvAccess/, 'API route must retain server-side entitlement checks');
assert.match(routeSource, /CURRENT_DV_NOTICE/, 'API route must return the current notice');
assert.match(cssSource, /library-reader-section p/, 'Reader typography styles must exist');

console.log('PASS: 4 substantive Premium guides');
console.log('PASS: current official DV issuance notice');
console.log('PASS: all guide sections and official source links');
console.log('PASS: document, DS-260, interview and medical key checks');
console.log('PASS: reader UI, progress markers, server entitlement gate and mobile typography');
console.log('All Premium Library smoke tests passed.');
