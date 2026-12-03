import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COUNTRIES } from '../lib/countries.mjs';
import {
  evaluateDvEligibility,
  hasCompleteChargeabilityAnswers,
  hasCompleteQualificationAnswers,
  isBirthCountryEligible,
} from '../lib/eligibility.mjs';

const base = {
  cycle: 'DV-2027', birthCountry: 'US', marriedAtEntry: 'no', spouseCountry: '',
  spouseWillEnterTogether: '', motherCountry: '', fatherCountry: '',
  parentBornOrResidentInBirthCountry: 'unknown', education: 'completed',
  workTwoYearsLastFive: '', workQualificationConfirmed: '', occupation: '',
};
const verified = { cycle: 'DV-2027', is_verified: true, excluded_country_codes: ['BD'] };
const unverified = { ...verified, is_verified: false };
const dv2027UnverifiedReview = evaluateDvEligibility(base, unverified);
const tests = [
  ['eligible country with a verified cycle list', base, verified, 'pass'],
  ['unverified cycle list must not guess', base, unverified, 'review'],
  ['excluded birth country with eligible spouse route', { ...base, birthCountry: 'BD', marriedAtEntry: 'yes', spouseCountry: 'US', spouseWillEnterTogether: 'yes' }, verified, 'pass'],
  ['excluded birth country with eligible parent route', { ...base, birthCountry: 'BD', parentBornOrResidentInBirthCountry: 'no', motherCountry: 'US' }, verified, 'pass'],
  ['excluded birth country without alternate route', { ...base, birthCountry: 'BD', parentBornOrResidentInBirthCountry: 'yes' }, verified, 'fail'],
  ['GED alone and no qualifying job', { ...base, education: 'ged_only', workTwoYearsLastFive: 'no' }, verified, 'fail'],
  ['uncertain education remains review even if stale work answers are yes', { ...base, education: 'unsure', workTwoYearsLastFive: 'yes', workJobZone45: 'yes', workSvp7Plus: 'yes' }, verified, 'review'],
  ['work route with consolidated O*NET qualification answer', { ...base, education: 'not_completed', workTwoYearsLastFive: 'yes', workQualificationConfirmed: 'yes' }, verified, 'pass'],
  ['legacy saved work route remains readable', { ...base, education: 'not_completed', workTwoYearsLastFive: 'yes', workJobZone45: 'yes', workSvp7Plus: 'yes' }, verified, 'pass'],
  ['dependent territory requires manual review', { ...base, birthCountry: 'PR' }, verified, 'review'],
];

for (const [name, form, config, expected] of tests) {
  const actual = evaluateDvEligibility(form, config).overallStatus;
  assert.equal(actual, expected, name + ': expected ' + expected + ', got ' + actual);
  console.log('PASS ' + name);
}

assert.equal(isBirthCountryEligible('US', verified), true, 'verified eligible country should skip chargeability step');
assert.equal(isBirthCountryEligible('RU', verified), true, 'Russia should skip chargeability when the verified cycle list does not exclude it');
assert.equal(isBirthCountryEligible('BD', verified), false, 'excluded country must retain chargeability step');
assert.equal(isBirthCountryEligible('US', unverified), false, 'unverified cycle list must not skip chargeability step');
assert.equal(isBirthCountryEligible('PR', verified), false, 'dependent territory must retain manual review');
assert.equal(
  dv2027UnverifiedReview.summary,
  'Официальный список стран для цикла DV-2027 ещё не опубликован, поэтому статус по стране предварительный. По образованию требования выполнены.',
  'DV-2027 unverified country-list result must explain the preliminary status while acknowledging that education passed',
);
assert.equal(
  evaluateDvEligibility({ ...base, cycle: 'DV-2028' }, unverified).summary.includes('DV-2027'),
  false,
  'the DV-2027-specific summary must not leak into other cycles',
);
console.log('PASS conditional chargeability branch rules and cycle-specific result summary');

assert.equal(hasCompleteChargeabilityAnswers({ ...base, marriedAtEntry: '', parentBornOrResidentInBirthCountry: 'unknown' }), false, 'marriage must be explicitly answered');
assert.equal(hasCompleteChargeabilityAnswers({ ...base, marriedAtEntry: 'no', parentBornOrResidentInBirthCountry: '' }), false, 'parent path must be explicitly answered');
assert.equal(hasCompleteChargeabilityAnswers({ ...base, marriedAtEntry: 'yes', spouseCountry: '', spouseWillEnterTogether: 'yes', parentBornOrResidentInBirthCountry: 'yes' }), false, 'spouse country is required when the spouse route may apply');
assert.equal(hasCompleteChargeabilityAnswers({ ...base, marriedAtEntry: 'yes', spouseCountry: '', spouseWillEnterTogether: 'no', parentBornOrResidentInBirthCountry: 'yes' }), true, 'spouse country is not required when the spouse route is explicitly unavailable');
assert.equal(hasCompleteChargeabilityAnswers({ ...base, marriedAtEntry: 'yes', spouseCountry: 'US', spouseWillEnterTogether: 'unknown', parentBornOrResidentInBirthCountry: 'yes' }), true, 'explicit unknown answer is allowed and results in review');
assert.equal(hasCompleteChargeabilityAnswers({ ...base, marriedAtEntry: 'no', parentBornOrResidentInBirthCountry: 'no', motherCountry: 'US', fatherCountry: '' }), false, 'both parent birth countries are required on parent path');
assert.equal(hasCompleteChargeabilityAnswers({ ...base, marriedAtEntry: 'no', parentBornOrResidentInBirthCountry: 'no', motherCountry: 'US', fatherCountry: 'CA' }), true, 'complete parent path answers are accepted');

assert.equal(hasCompleteQualificationAnswers({ ...base, education: '' }), false, 'education must be answered');
assert.equal(hasCompleteQualificationAnswers({ ...base, education: 'completed' }), true, 'education Yes is a complete qualification answer');
assert.equal(hasCompleteQualificationAnswers({ ...base, education: 'not_completed' }), false, 'work-path questions must be answered after education No');
assert.equal(hasCompleteQualificationAnswers({ ...base, education: 'not_completed', workTwoYearsLastFive: 'yes', workQualificationConfirmed: 'unknown' }), true, 'explicit O*NET uncertainty is accepted for a review result');
console.log('PASS mandatory-answer validation');

assert.equal(COUNTRIES.find(item => item.code === 'US')?.territory, false, 'US must not be marked as a territory');
assert.equal(COUNTRIES.find(item => item.code === 'BD')?.territory, false, 'Bangladesh must not be marked as a territory');
assert.equal(COUNTRIES.find(item => item.code === 'HK')?.territory, true, 'Hong Kong must be manually reviewed');

const page = readFileSync(new URL('../app/eligibility/page.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../app/eligibility/eligibility.css', import.meta.url), 'utf8');
assert.match(page, /isBirthCountryEligible\(eligibilityForm\.birthCountry, cycleConfig\)/, 'wizard must use verified country status for conditional branching');
assert.match(page, /marriedAtEntry: ''/, 'marriage choice must start unselected');
assert.match(page, /parentBornOrResidentInBirthCountry: ''/, 'parent-path choice must start unselected');
assert.match(page, /workQualificationConfirmed: ''/, 'combined O*NET choice must start unselected');
assert.match(page, /hasCompleteChargeabilityAnswers\(eligibilityForm\)/, 'chargeability step must block until required answers are complete');
assert.match(page, /hasCompleteQualificationAnswers\(eligibilityForm\)/, 'qualification step must block until required answers are complete');
assert.match(page, /setSaveEligibilityToProfile\(true\)/, 'new checks must save to profile by default');
assert.match(page, /useState\(true\);\n  const \[eligibilityHistory/, 'save-to-profile checkbox must be checked on first render');
assert.match(page, /Для DV важна страна рождения, а не гражданство или место проживания\./, 'first-step info copy must be short');
assert.match(page, /Официальный список стран для DV-2027 ещё не опубликован/, 'unverified DV-2027 chargeability step must explain why it still appears');
assert.doesNotMatch(page, /Не уверен\(а\)/, 'segmented controls must use the compact Не знаю label');
assert.doesNotMatch(page, /workSvp7Plus/, 'current UI must not show a separate SVP question');
const spouseSection = page.split('<h3>Через супруга / супругу</h3>')[1]?.split('<h3>Через родителей</h3>')[0] || '';
assert.ok(spouseSection.indexOf('Страна рождения супруга / супруги') < spouseSection.indexOf('eligibility-spouse-tip'), 'spouse birth-country selector must appear immediately after the marriage choice and before the explanatory tip');
assert.match(page, /eligibilityForm\.education === 'not_completed'/, 'work alternative must appear only after No');
assert.match(page, /<SegmentedChoice/, 'short yes/no questions must use segmented controls');
assert.match(page, /‹<\/span> Сервисы/, 'wizard and results must include Services navigation');
assert.match(page, /eligibility-history-item/, 'history entries must be actionable grouped rows');
assert.match(page, /Предварительно: вы подходите/, 'result must use preliminary wording');
assert.doesNotMatch(page, /Проверить соответствие/, 'primary action must remain a single-line label');
assert.doesNotMatch(page, /подтверждён администратором/, 'internal admin wording must not reach users');
assert.ok(page.indexOf('Официальные инструкции <span') < page.indexOf('Оценка носит информационный характер'), 'official instructions must appear before the final disclaimer');
assert.match(
  page,
  /Страна рождения супруга \/ супруги[\s\S]*?eligibility-select-wrap[\s\S]*?eligibility-spouse-tip/,
  'spouse country selector must remain directly after the marriage choice and before explanatory content',
);
assert.match(css, /eligibility-save-option input\s*\{[^}]*width: 22px[^}]*height: 22px[^}]*border-radius: 50%/s, 'save checkbox must be a 22px circle');
assert.match(css, /eligibility-step-panel > \.native-info-box:first-child\s*\{[^}]*padding: 12px 14px/s, 'first-step info box must use compact vertical padding');
console.log('PASS eligibility wizard and result UI regression checks');

console.log('PASS country metadata (' + COUNTRIES.length + ' entries)');
console.log('All ' + (tests.length + 10) + ' eligibility behavior, validation and UI checks passed.');
