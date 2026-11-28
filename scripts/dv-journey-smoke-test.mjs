import assert from 'node:assert/strict';
import { buildPreparationJourney, buildWinnerJourney } from '../lib/dv-journey.mjs';
import { WINNER_STAGE_OPTIONS, WINNER_TASK_GROUPS, WINNER_ALL_TASKS } from '../lib/winner-center.mjs';

const preparationTasks = [
  { id: 'eligibility', title: 'Проверка участия', detail: 'Проверьте страну и квалификацию.' },
  { id: 'passport', title: 'Паспортные требования', detail: 'Сверьте требования цикла.' },
  { id: 'documents', title: 'Документы', detail: 'Соберите supporting documents.' },
  { id: 'photo', title: 'Фотография', detail: 'Подготовьте корректную фотографию.' },
  { id: 'family', title: 'Сведения о семье', detail: 'Проверьте данные членов семьи.' },
  { id: 'official', title: 'Официальные инструкции', detail: 'Сверьте официальный источник.' },
];

const first = buildPreparationJourney(preparationTasks, []);
assert.equal(first.type, 'preparation');
assert.equal(first.title, 'Проверка участия');
assert.equal(first.targetSection, 'eligibility');
assert.equal(first.progress, 0);

const middle = buildPreparationJourney(preparationTasks, ['eligibility', 'passport']);
assert.equal(middle.title, 'Документы');
assert.equal(middle.completed, 2);
assert.equal(middle.progress, 33);
assert.equal(middle.targetSection, 'documents');

const savedPass = buildPreparationJourney(preparationTasks, [], {
  overall_status: 'pass',
  cycle: 'DV-2027',
}, 'DV-2027');
assert.equal(savedPass.completed, 1);
assert.equal(savedPass.progress, 17);
assert.equal(savedPass.title, 'Паспортные требования');

const oldCycleFail = buildPreparationJourney(preparationTasks, [], {
  overall_status: 'fail',
  cycle: 'DV-2027',
}, 'DV-2028');
assert.equal(oldCycleFail.title, 'Проверка участия');
assert.equal(oldCycleFail.progress, 0);

const review = buildPreparationJourney(preparationTasks, ['eligibility', 'passport', 'photo'], {
  overall_status: 'review',
  cycle: 'DV-2028',
});
assert.equal(review.title, 'Перепроверьте результат участия');
assert.equal(review.targetSection, 'eligibility');
assert.match(review.description, /ручной оценки/);

const fail = buildPreparationJourney(preparationTasks, ['eligibility'], { overall_status: 'fail' });
assert.match(fail.description, /не является решением Госдепартамента/);

const finished = buildPreparationJourney(preparationTasks, preparationTasks.map((task) => task.id), { overall_status: 'pass' });
assert.equal(finished.progress, 100);
assert.equal(finished.total, 6);
assert.equal(finished.title, 'Базовый план пройден');
assert.equal(finished.targetSection, 'preparation');

const selected = buildWinnerJourney({
  stage: 'selected',
  stageOptions: WINNER_STAGE_OPTIONS,
  groups: WINNER_TASK_GROUPS,
  completedTaskIds: [],
});
assert.equal(selected.type, 'winner');
assert.equal(selected.targetTab, 'overview');
assert.equal(selected.title, WINNER_TASK_GROUPS.overview.items[0].title);

const afterDs260 = buildWinnerJourney({
  stage: 'ds260_submitted',
  stageOptions: WINNER_STAGE_OPTIONS,
  groups: WINNER_TASK_GROUPS,
  completedTaskIds: [],
});
assert.equal(afterDs260.targetTab, 'documents');
assert.equal(afterDs260.title, WINNER_TASK_GROUPS.documents.items[0].title);

const interviewScheduled = buildWinnerJourney({
  stage: 'interview_scheduled',
  stageOptions: WINNER_STAGE_OPTIONS,
  groups: WINNER_TASK_GROUPS,
  completedTaskIds: [],
});
assert.equal(interviewScheduled.targetTab, 'medical');
assert.equal(interviewScheduled.title, WINNER_TASK_GROUPS.medical.items[0].title);

const interviewDone = buildWinnerJourney({
  stage: 'interview_completed',
  stageOptions: WINNER_STAGE_OPTIONS,
  groups: WINNER_TASK_GROUPS,
  completedTaskIds: [],
});
assert.equal(interviewDone.targetTab, 'after');
assert.equal(interviewDone.title, WINNER_TASK_GROUPS.after.items[0].title);

const allRelevantAfter = WINNER_ALL_TASKS.filter((task) => {
  const targetSections = ['medical', 'interview', 'after'];
  return targetSections.some((section) => (WINNER_TASK_GROUPS[section]?.items || []).some((entry) => entry.id === task.id));
}).map((task) => task.id);
const completedLater = buildWinnerJourney({
  stage: 'interview_scheduled',
  stageOptions: WINNER_STAGE_OPTIONS,
  groups: WINNER_TASK_GROUPS,
  completedTaskIds: allRelevantAfter,
});
assert.equal(completedLater.progress, 100);
assert.equal(completedLater.targetSection, 'winner');

const unknownStage = buildWinnerJourney({
  stage: 'not-a-real-stage',
  stageOptions: WINNER_STAGE_OPTIONS,
  groups: WINNER_TASK_GROUPS,
  completedTaskIds: [],
});
assert.equal(unknownStage.targetTab, 'overview');
assert.equal(unknownStage.total, WINNER_ALL_TASKS.length);

console.log('All 13 DV Journey tests passed.');
