import assert from 'node:assert/strict';
import { COUNTRIES } from '../lib/countries.mjs';
import { evaluateDvEligibility } from '../lib/eligibility.mjs';

const base = {
  cycle: 'DV-2027', birthCountry: 'US', marriedAtEntry: 'no', spouseCountry: '',
  spouseWillEnterTogether: 'unknown', motherCountry: '', fatherCountry: '',
  parentBornOrResidentInBirthCountry: 'unknown', education: 'completed',
  workTwoYearsLastFive: 'unknown', workJobZone45: 'unknown', workSvp7Plus: 'unknown', occupation: '',
};
const verified = { cycle: 'DV-2027', is_verified: true, excluded_country_codes: ['BD'] };
const tests = [
  ['eligible country with a verified cycle list', base, verified, 'pass'],
  ['unverified cycle list must not guess', base, { ...verified, is_verified: false }, 'review'],
  ['excluded birth country with eligible spouse route', { ...base, birthCountry: 'BD', marriedAtEntry: 'yes', spouseCountry: 'US', spouseWillEnterTogether: 'yes' }, verified, 'pass'],
  ['excluded birth country with eligible parent route', { ...base, birthCountry: 'BD', parentBornOrResidentInBirthCountry: 'no', motherCountry: 'US' }, verified, 'pass'],
  ['excluded birth country without alternate route', { ...base, birthCountry: 'BD', parentBornOrResidentInBirthCountry: 'yes' }, verified, 'fail'],
  ['GED alone and no qualifying job', { ...base, education: 'ged_only', workTwoYearsLastFive: 'no' }, verified, 'fail'],
  ['uncertain education and work', { ...base, education: 'unsure' }, verified, 'review'],
  ['work route with all required answers', { ...base, education: 'not_completed', workTwoYearsLastFive: 'yes', workJobZone45: 'yes', workSvp7Plus: 'yes' }, verified, 'pass'],
  ['dependent territory requires manual review', { ...base, birthCountry: 'PR' }, verified, 'review'],
];

for (const [name, form, config, expected] of tests) {
  const actual = evaluateDvEligibility(form, config).overallStatus;
  assert.equal(actual, expected, `${name}: expected ${expected}, got ${actual}`);
  console.log(`PASS ${name}`);
}
assert.equal(COUNTRIES.find(item => item.code === 'US')?.territory, false, 'US must not be marked as a territory');
assert.equal(COUNTRIES.find(item => item.code === 'BD')?.territory, false, 'Bangladesh must not be marked as a territory');
assert.equal(COUNTRIES.find(item => item.code === 'HK')?.territory, true, 'Hong Kong must be manually reviewed');
console.log(`PASS country metadata (${COUNTRIES.length} entries)`);
console.log(`All ${tests.length + 1} eligibility smoke tests passed.`);
