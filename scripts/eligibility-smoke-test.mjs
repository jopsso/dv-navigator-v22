import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COUNTRIES } from '../lib/countries.mjs';
import { evaluateDvEligibility, isBirthCountryEligible } from '../lib/eligibility.mjs';

const base = {
  cycle: 'DV-2027', birthCountry: 'US', marriedAtEntry: 'no', spouseCountry: '',
  spouseWillEnterTogether: 'unknown', motherCountry: '', fatherCountry: '',
  parentBornOrResidentInBirthCountry: 'unknown', education: 'completed',
  workTwoYearsLastFive: 'unknown', workJobZone45: 'unknown', workSvp7Plus: 'unknown', occupation: '',
};
const verified = { cycle: 'DV-2027', is_verified: true, excluded_country_codes: ['BD'] };
const unverified = { ...verified, is_verified: false };
const tests = [
  ['eligible country with a verified cycle list', base, verified, 'pass'],
  ['unverified cycle list must not guess', base, unverified, 'review'],
  ['excluded birth country with eligible spouse route', { ...base, birthCountry: 'BD', marriedAtEntry: 'yes', spouseCountry: 'US', spouseWillEnterTogether: 'yes' }, verified, 'pass'],
  ['excluded birth country with eligible parent route', { ...base, birthCountry: 'BD', parentBornOrResidentInBirthCountry: 'no', motherCountry: 'US' }, verified, 'pass'],
  ['excluded birth country without alternate route', { ...base, birthCountry: 'BD', parentBornOrResidentInBirthCountry: 'yes' }, verified, 'fail'],
  ['GED alone and no qualifying job', { ...base, education: 'ged_only', workTwoYearsLastFive: 'no' }, verified, 'fail'],
  ['uncertain education remains review even if stale work answers are yes', { ...base, education: 'unsure', workTwoYearsLastFive: 'yes', workJobZone45: 'yes', workSvp7Plus: 'yes' }, verified, 'review'],
  ['work route with all required answers', { ...base, education: 'not_completed', workTwoYearsLastFive: 'yes', workJobZone45: 'yes', workSvp7Plus: 'yes' }, verified, 'pass'],
  ['dependent territory requires manual review', { ...base, birthCountry: 'PR' }, verified, 'review'],
];

for (const [name, form, config, expected] of tests) {
  const actual = evaluateDvEligibility(form, config).overallStatus;
  assert.equal(actual, expected, name + ': expected ' + expected + ', got ' + actual);
  console.log('PASS ' + name);
}

assert.equal(isBirthCountryEligible('US', verified), true, 'verified eligible country should skip chargeability step');
assert.equal(isBirthCountryEligible('BD', verified), false, 'excluded country must retain chargeability step');
assert.equal(isBirthCountryEligible('US', unverified), false, 'unverified cycle list must not skip chargeability step');
assert.equal(isBirthCountryEligible('PR', verified), false, 'dependent territory must retain manual review');
console.log('PASS conditional chargeability branch rules');

assert.equal(COUNTRIES.find(item => item.code === 'US')?.territory, false, 'US must not be marked as a territory');
assert.equal(COUNTRIES.find(item => item.code === 'BD')?.territory, false, 'Bangladesh must not be marked as a territory');
assert.equal(COUNTRIES.find(item => item.code === 'HK')?.territory, true, 'Hong Kong must be manually reviewed');

const page = readFileSync(new URL('../app/eligibility/page.js', import.meta.url), 'utf8');
assert.match(page, /isBirthCountryEligible\(eligibilityForm\.birthCountry, cycleConfig\)/, 'wizard must use verified country status for conditional branching');
assert.match(page, /eligibilityForm\.education === 'not_completed'/, 'work alternative must appear only after No');
assert.match(page, /<SegmentedChoice/, 'short yes/no questions must use segmented controls');
assert.match(page, /‹<\/span> Сервисы/, 'wizard and results must include Services navigation');
assert.match(page, /eligibility-history-item/, 'history entries must be actionable grouped rows');
assert.match(page, /Предварительно: вы подходите/, 'result must use preliminary wording');
assert.doesNotMatch(page, /Проверить соответствие/, 'primary action must remain a single-line label');
assert.doesNotMatch(page, /подтверждён администратором/, 'internal admin wording must not reach users');
console.log('PASS eligibility wizard and result UI regression checks');

console.log('PASS country metadata (' + COUNTRIES.length + ' entries)');
console.log('All ' + (tests.length + 2) + ' eligibility behavior and UI checks passed.');
