import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canTransitionEditorial, isOfficialGovernmentSource, isWithinEditorialDateRange, sortEditorialArticles, summarizeEditorialQueue } from '../lib/dv-editorial.mjs';

assert.equal(isOfficialGovernmentSource('https://travel.state.gov/content/example'), true);
assert.equal(isOfficialGovernmentSource('https://www.federalregister.gov/documents/example'), true);
assert.equal(isOfficialGovernmentSource('http://travel.state.gov/example'), false);
assert.equal(isOfficialGovernmentSource('https://travel.state.gov.example.com/'), false);
assert.equal(isOfficialGovernmentSource('https://example.com/'), false);

const datedArticle = { updated_at: '2026-11-27T18:00:00.000Z' };
assert.equal(isWithinEditorialDateRange(datedArticle, '2026-11-27', '2026-11-27'), true);
assert.equal(isWithinEditorialDateRange(datedArticle, '2026-11-28', ''), false);
assert.equal(isWithinEditorialDateRange(datedArticle, '', '2026-11-26'), false);
assert.equal(isWithinEditorialDateRange({}, '', '2026-11-26'), false);

const needsReview = { status: 'draft', editorial_status: 'needs_review', priority: 'normal', source_url: 'https://travel.state.gov/example' };
assert.equal(canTransitionEditorial(needsReview, 'verified'), true);
assert.equal(canTransitionEditorial(needsReview, 'ready_to_publish'), false);
assert.equal(canTransitionEditorial(needsReview, 'published'), false);

const verified = { ...needsReview, editorial_status: 'verified', last_verified_at: '2026-11-27T12:00:00.000Z' };
assert.equal(canTransitionEditorial(verified, 'ready_to_publish'), true);
assert.equal(canTransitionEditorial(verified, 'published'), false);
assert.equal(canTransitionEditorial(verified, 'needs_review'), true);

const ready = { ...verified, editorial_status: 'ready_to_publish' };
assert.equal(canTransitionEditorial(ready, 'published'), true);
assert.equal(canTransitionEditorial({ ...ready, last_verified_at: null }, 'published'), false);
assert.equal(canTransitionEditorial({ ...ready, source_url: 'https://example.com' }, 'published'), false);
assert.equal(canTransitionEditorial({ ...ready, status: 'archived' }, 'published'), false);

const ordered = sortEditorialArticles([
  { id: 'normal', priority: 'normal', editorial_status: 'needs_review', updated_at: '2026-11-27' },
  { id: 'high', priority: 'high', editorial_status: 'verified', updated_at: '2026-11-27' },
  { id: 'critical', priority: 'critical', editorial_status: 'published', updated_at: '2026-11-27' },
]);
assert.deepEqual(ordered.map(item => item.id), ['critical', 'high', 'normal']);

assert.deepEqual(summarizeEditorialQueue([
  { status: 'draft', editorial_status: 'needs_review', priority: 'critical' },
  { status: 'draft', editorial_status: 'verified', priority: 'high' },
  { status: 'draft', editorial_status: 'ready_to_publish', priority: 'normal' },
  { status: 'published', editorial_status: 'published', priority: 'normal' },
  { status: 'archived', editorial_status: 'needs_review', priority: 'critical' },
]), { total: 4, needs_review: 1, verified: 1, ready_to_publish: 1, published: 1, critical: 1, high: 1 });

console.log('DV editorial queue smoke tests passed.');


const adminPageSource = readFileSync(new URL('../app/admin/page.js', import.meta.url), 'utf8');
assert.ok(adminPageSource.includes('articleFormRef'));
assert.ok(adminPageSource.includes("scrollIntoView({ behavior: 'smooth', block: 'start' })"));
assert.ok(adminPageSource.includes('focus({ preventScroll: true })'));
const editHandlerSource = adminPageSource.split('function editArticle(article) {')[1]?.split('\n  }')[0] || '';
assert.ok(!editHandlerSource.includes('window.scrollTo'));

const publicPageSource = readFileSync(new URL('../app/news/page.js', import.meta.url), 'utf8');
assert.ok(publicPageSource.includes('function renderNewsText(value)'));
assert.ok(publicPageSource.includes('function renderNewsBody(body)'));
assert.ok(publicPageSource.includes('news-body-section'));
assert.ok(publicPageSource.includes('renderNewsBody(item.body)'));

console.log('DV editorial UI and admin edit regression tests passed.');
