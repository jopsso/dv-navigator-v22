import assert from 'node:assert/strict';
import { derivePreparationProgress } from '../lib/preparation-progress.mjs';

const completeDoc = {
  applicant: { firstName: 'IVAN', lastName: 'IVANOV', passportExpiry: '2030-12-31' },
  originalChecks: [true],
  family: [],
};
const complete = derivePreparationProgress({
  documentProfile: completeDoc,
  checkedIds: ['family_mode_single', 'application_fee_ready'],
  preparedPhotos: [{ participantId: 'applicant', width: 600, height: 600, sizeBytes: 120000 }],
  latestEligibility: { overall_status: 'pass', cycle: 'DV-2027' },
  now: new Date('2026-12-04T12:00:00Z').getTime(),
});
assert.deepEqual(complete.completion, [true, true, true, true, true]);
assert.equal(complete.completedCount, 5);
assert.equal(complete.progressPercent, 100);
assert.equal(complete.nextStep, null);

const noEligibility = derivePreparationProgress({ now: Date.now() });
assert.equal(noEligibility.completedCount, 0);
assert.equal(noEligibility.nextIncomplete, 0);
assert.equal(noEligibility.nextStep.route, '/eligibility');

const missingPhoto = derivePreparationProgress({
  documentProfile: completeDoc,
  checkedIds: ['family_mode_single'],
  latestEligibility: { overall_status: 'pass', cycle: 'DV-2027' },
  now: new Date('2026-12-04T12:00:00Z').getTime(),
});
assert.equal(missingPhoto.nextIncomplete, 3);
assert.match(missingPhoto.nextStep.label, /фото 600×600 JPEG/);
assert.equal(missingPhoto.nextStep.route, '/photo?participant=applicant');

const expiredPassport = derivePreparationProgress({
  documentProfile: { ...completeDoc, applicant: { ...completeDoc.applicant, passportExpiry: '2025-01-01' } },
  checkedIds: ['family_mode_single'],
  latestEligibility: { overall_status: 'pass', cycle: 'DV-2027' },
  now: new Date('2026-12-04T12:00:00Z').getTime(),
});
assert.equal(expiredPassport.passportReady, false);
assert.equal(expiredPassport.nextIncomplete, 1);

const familyNotConfirmed = derivePreparationProgress({
  documentProfile: { ...completeDoc, family: [{ id: 'spouse', role: 'spouse' }] },
  checkedIds: ['family_mode_family', 'family_spouse_confirmed', 'family_children_confirmed'],
  latestEligibility: { overall_status: 'pass', cycle: 'DV-2027' },
  now: new Date('2026-12-04T12:00:00Z').getTime(),
});
assert.equal(familyNotConfirmed.familyAuditReady, false);
assert.equal(familyNotConfirmed.nextIncomplete, 2);
console.log('Five-step My Plan/Home progress parity tests passed.');
