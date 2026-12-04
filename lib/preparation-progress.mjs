import { ACTIVE_PROGRAM_CYCLE } from './dv-program-cycle.mjs';

const TASK_IDS = Object.freeze(['eligibility', 'passport', 'family', 'photo', 'fee']);

function isFutureDate(value, now) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  return new Date(value + 'T23:59:59').getTime() >= Number(now);
}

export function derivePreparationProgress({
  documentProfile = null,
  checkedIds = [],
  preparedPhotos = [],
  latestEligibility = null,
  now = Date.now(),
} = {}) {
  const applicant = documentProfile?.applicant || {};
  const family = Array.isArray(documentProfile?.family) ? documentProfile.family : [];
  const checked = new Set(Array.isArray(checkedIds) ? checkedIds : []);
  const prepared = new Set((Array.isArray(preparedPhotos) ? preparedPhotos : [])
    .map(item => item?.participantId)
    .filter(value => typeof value === 'string' && value));

  const participants = [{
    id: 'applicant',
    role: 'Заявитель',
    displayName: [applicant.firstName, applicant.lastName].filter(Boolean).join(' ').trim(),
  }];
  const spouse = family.find(person => person.role === 'spouse');
  if (spouse) participants.push({
    id: String(spouse.id || 'spouse'),
    role: 'Супруг(а)',
    displayName: [spouse.firstName, spouse.lastName].filter(Boolean).join(' ').trim(),
  });
  family.filter(person => person.role === 'child').forEach((child, index) => participants.push({
    id: String(child.id || 'child-' + index),
    role: 'Ребёнок',
    displayName: [child.firstName, child.lastName].filter(Boolean).join(' ').trim(),
  }));

  const relevantEligibility = latestEligibility?.cycle === ACTIVE_PROGRAM_CYCLE ? latestEligibility : null;
  const eligibilityIsReady = relevantEligibility?.overall_status === 'pass';
  const passportNamesReady = Boolean(
    String(applicant.lastName || '').trim() && String(applicant.firstName || '').trim(),
  );
  const passportReady = passportNamesReady
    && isFutureDate(applicant.passportExpiry, now)
    && !applicant.noPassport
    && Boolean(documentProfile?.originalChecks?.[0]);
  const familyMode = checked.has('family_mode_single')
    ? 'single'
    : checked.has('family_mode_family') ? 'family' : '';
  const familyChecksComplete = checked.has('family_spouse_confirmed')
    && checked.has('family_children_confirmed')
    && checked.has('family_documents_confirmed')
    && family.length > 0;
  const familyAuditReady = familyMode === 'single'
    ? family.length === 0
    : familyMode === 'family' && familyChecksComplete;
  const preparedPhotoCount = participants.filter(person => prepared.has(person.id)).length;
  const allPhotosReady = participants.length > 0 && preparedPhotoCount === participants.length;
  const feeReady = checked.has('application_fee_ready');
  const completion = [eligibilityIsReady, passportReady, familyAuditReady, allPhotosReady, feeReady];
  const completedCount = completion.filter(Boolean).length;
  const nextIncomplete = completion.indexOf(false);
  const steps = [
    { id: TASK_IDS[0], label: 'Проверить допуск к лотерее', route: '/eligibility' },
    { id: TASK_IDS[1], label: 'Заполнить ФИО и срок действия паспорта', route: '/documents' },
    { id: TASK_IDS[2], label: 'Проверить состав семьи', route: '/preparation?open=family-audit' },
    { id: TASK_IDS[3], label: 'Подготовить фото 600×600 JPEG', route: '/photo?participant=' + encodeURIComponent(participants.find(person => !prepared.has(person.id))?.id || 'applicant') },
    { id: TASK_IDS[4], label: 'Подготовить карту для регистрационного сбора $1', route: '/library/entry-rules' },
  ];

  return {
    participants,
    preparedPhotoCount,
    participantCount: participants.length,
    eligibilityIsReady,
    passportReady,
    familyAuditReady,
    allPhotosReady,
    feeReady,
    completion,
    completedCount,
    total: TASK_IDS.length,
    progressPercent: Math.round(completedCount / TASK_IDS.length * 100),
    nextIncomplete,
    nextStep: nextIncomplete >= 0 ? steps[nextIncomplete] : null,
  };
}

export const PREPARATION_TASK_IDS = TASK_IDS;
