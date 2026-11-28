import assert from 'node:assert/strict';
import { buildSectionHref, resolveSectionFromUrl, SECTION_IDS } from '../lib/section-navigation.mjs';

assert.equal(resolveSectionFromUrl('https://example.test/'), 'home');
assert.equal(resolveSectionFromUrl('https://example.test/?section=library'), 'library');
assert.equal(resolveSectionFromUrl('https://example.test/#premium'), 'premium');
assert.equal(resolveSectionFromUrl('https://example.test/tools'), 'tools');
assert.equal(resolveSectionFromUrl('https://example.test/winner?section=profile'), 'winner');
assert.equal(resolveSectionFromUrl('https://example.test/unknown?section=photo'), 'photo');
assert.equal(resolveSectionFromUrl('https://example.test/unknown#news'), 'news');
assert.equal(resolveSectionFromUrl('https://example.test/unknown?section=invalid#also-invalid'), 'home');

let roundTripChecks = 0;
for (const section of SECTION_IDS) {
  const href = buildSectionHref(section, 'https://example.test/?campaign=telegram&section=old#old');
  const url = new URL(href, 'https://example.test');
  assert.equal(resolveSectionFromUrl(url.href), section, `Round-trip route for ${section}`);
  assert.equal(url.searchParams.get('campaign'), 'telegram');
  assert.equal(url.searchParams.has('section'), false);
  assert.equal(url.hash, '');
  roundTripChecks += 4;
}

assert.equal(buildSectionHref('tools', 'https://example.test/?x=1'), '/tools?x=1');
assert.equal(buildSectionHref('home', 'https://example.test/profile?x=1'), '/?x=1');
assert.equal(buildSectionHref('not-a-section', 'https://example.test/tools'), '/');

const totalChecks = 8 + roundTripChecks + 3;
console.log(`All ${totalChecks} navigation route checks passed (${SECTION_IDS.length} section destinations).`);
