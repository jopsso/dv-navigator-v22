import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACTIVE_PROGRAM_CYCLE } from '../lib/dv-program-cycle.mjs';
import { derivePreparationProgress } from '../lib/preparation-progress.mjs';
import { WINNER_ALL_TASKS } from '../lib/winner-center.mjs';
import { getWinnerProgress } from '../lib/winner-progress.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const now = Date.parse('2026-12-04T12:00:00.000Z');

const completeProfile = {
  applicant: {
    firstName: 'IVAN',
    lastName: 'IVANOV',
    passportExpiry: '2030-12-31',
    noPassport: false,
  },
  originalChecks: [true],
  family: [],
};
const singleMode = ['family_mode_single', 'application_fee_ready'];
const fullProgress = derivePreparationProgress({
  documentProfile: completeProfile,
  checkedIds: singleMode,
  preparedPhotos: [{ participantId: 'applicant' }],
  latestEligibility: { overall_status: 'pass', cycle: ACTIVE_PROGRAM_CYCLE },
  now,
});
assert.deepEqual(fullProgress.completion, [true, true, true, true, true]);
assert.equal(fullProgress.progressPercent, 100);
assert.equal(fullProgress.completedCount, 5);
assert.equal(fullProgress.nextStep, null);

// Empty profiles begin with eligibility; an old-cycle result never carries over.
const emptyProgress = derivePreparationProgress({ now });
assert.equal(emptyProgress.nextStep.route, '/eligibility');
const staleCycle = derivePreparationProgress({
  documentProfile: completeProfile,
  checkedIds: singleMode,
  preparedPhotos: [{ participantId: 'applicant' }],
  latestEligibility: { overall_status: 'pass', cycle: 'DV-2026' },
  now,
});
assert.equal(staleCycle.eligibilityIsReady, false);
assert.equal(staleCycle.nextStep.route, '/eligibility');

// Passport readiness and family review remain independent checklist milestones.
const missingPassport = derivePreparationProgress({
  documentProfile: { ...completeProfile, applicant: { ...completeProfile.applicant, passportExpiry: '2020-01-01' } },
  checkedIds: [...singleMode],
  preparedPhotos: [{ participantId: 'applicant' }],
  latestEligibility: { overall_status: 'pass', cycle: ACTIVE_PROGRAM_CYCLE },
  now,
});
assert.equal(missingPassport.nextStep.route, '/documents');

const familyProfile = {
  applicant: completeProfile.applicant,
  originalChecks: [true],
  family: [
    { id: 'spouse-1', role: 'spouse', firstName: 'ANNA', lastName: 'IVANOVA' },
    { id: 'child-1', role: 'child', firstName: 'ALEX', lastName: 'IVANOV' },
  ],
};
const familyChecks = [
  'family_mode_family',
  'family_spouse_confirmed',
  'family_children_confirmed',
  'family_documents_confirmed',
  'application_fee_ready',
];
const familyProgress = derivePreparationProgress({
  documentProfile: familyProfile,
  checkedIds: familyChecks,
  preparedPhotos: [
    { participantId: 'applicant' },
    { participantId: 'child-1' },
  ],
  latestEligibility: { overall_status: 'pass', cycle: ACTIVE_PROGRAM_CYCLE },
  now,
});
assert.equal(familyProgress.participantCount, 3);
assert.equal(familyProgress.familyAuditReady, true);
assert.equal(familyProgress.preparedPhotoCount, 2);
assert.equal(familyProgress.nextStep.route, '/photo?participant=spouse-1');

const unconfirmedFamily = derivePreparationProgress({
  documentProfile: familyProfile,
  checkedIds: ['application_fee_ready'],
  preparedPhotos: [{ participantId: 'applicant' }],
  latestEligibility: { overall_status: 'pass', cycle: ACTIVE_PROGRAM_CYCLE },
  now,
});
assert.equal(unconfirmedFamily.nextStep.route, '/preparation?open=family-audit');

// Winner Center progress is derived from the same task dictionary used by its UI.
const emptyWinner = getWinnerProgress([], WINNER_ALL_TASKS);
assert.equal(emptyWinner.completed, 0);
assert.equal(emptyWinner.total, WINNER_ALL_TASKS.length);
assert.equal(emptyWinner.percent, 0);
const partialWinner = getWinnerProgress(WINNER_ALL_TASKS.slice(0, 2).map((task) => task.id), WINNER_ALL_TASKS);
assert.equal(partialWinner.completed, 2);
assert.ok(partialWinner.percent > 0 && partialWinner.percent < 100);
const finishedWinner = getWinnerProgress(WINNER_ALL_TASKS.map((task) => task.id), WINNER_ALL_TASKS);
assert.equal(finishedWinner.completed, WINNER_ALL_TASKS.length);
assert.equal(finishedWinner.percent, 100);
assert.deepEqual(getWinnerProgress([], []), { completed: 0, total: 0, percent: 0 });

// Guard the actual application wiring, not the retired journey-card implementation.
const homePage = read('app/page.js');
const preparationPage = read('app/preparation/page.js');
const winnerPage = read('app/winner/page.js');
const packageJson = JSON.parse(read('package.json'));
assert.match(homePage, /derivePreparationProgress/);
assert.match(preparationPage, /derivePreparationProgress/);
assert.match(winnerPage, /getWinnerProgress/);
assert.doesNotMatch([homePage, preparationPage, winnerPage].join('\n'), /PersonalJourneyCard|buildPreparationJourney|buildWinnerJourney/);
assert.equal(packageJson.scripts['test:dv-journey'], 'node scripts/dv-journey-smoke-test.mjs');
assert.ok(packageJson.scripts.build.includes('npm run test:dv-journey'));

console.log('Active DV-2027 preparation progress and Winner Center progress tests passed.');
