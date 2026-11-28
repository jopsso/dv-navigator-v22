const PREPARATION_TARGETS = Object.freeze({
  eligibility: { section: 'eligibility', icon: 'check' },
  passport: { section: 'preparation', icon: 'file' },
  photo: { section: 'photo', icon: 'camera' },
  documents: { section: 'documents', icon: 'folder' },
  family: { section: 'preparation', icon: 'user' },
  official: { section: 'preparation', icon: 'clipboard' },
});

const WINNER_SECTION_ORDER = Object.freeze(['overview', 'ds260', 'documents', 'medical', 'interview', 'after']);
const WINNER_STAGE_START = Object.freeze({
  selected: 'overview',
  ds260_in_progress: 'ds260',
  ds260_submitted: 'documents',
  waiting: 'documents',
  interview_scheduled: 'medical',
  interview_completed: 'after',
  visa_issued: 'after',
});
const WINNER_SECTION_ICONS = Object.freeze({
  overview: 'award',
  ds260: 'file',
  documents: 'folder',
  medical: 'calendar',
  interview: 'user',
  after: 'globe',
});

function percentage(completed, total) {
  return total > 0 ? Math.round((completed / total) * 100) : 100;
}

export function buildPreparationJourney(tasks = [], completedTaskIds = [], latestEligibility = null, selectedCycle = '') {
  const safeTasks = Array.isArray(tasks) ? tasks.filter((task) => task && typeof task.id === 'string') : [];
  const completedSet = new Set(Array.isArray(completedTaskIds) ? completedTaskIds.filter((id) => typeof id === 'string') : []);
  const normalizedCycle = String(selectedCycle || '').trim().toUpperCase();
  const resultCycle = String(latestEligibility?.cycle || '').trim().toUpperCase();
  const relevantEligibility = latestEligibility && (!normalizedCycle || resultCycle === normalizedCycle) ? latestEligibility : null;
  const eligibilityStatus = ['pass', 'review', 'fail'].includes(relevantEligibility?.overall_status)
    ? relevantEligibility.overall_status
    : null;
  if (eligibilityStatus === 'pass') completedSet.add('eligibility');
  const completed = safeTasks.filter((task) => completedSet.has(task.id)).length;
  const nextTask = safeTasks.find((task) => !completedSet.has(task.id)) || null;
  const needsEligibilityReview = Boolean(eligibilityStatus && eligibilityStatus !== 'pass');
  const eligibilityTask = safeTasks.find((task) => task.id === 'eligibility') || null;
  const actionTask = needsEligibilityReview ? eligibilityTask : nextTask;
  const isComplete = !actionTask;
  const stageTask = needsEligibilityReview ? eligibilityTask : nextTask || safeTasks[safeTasks.length - 1] || null;

  let stageTitle = 'Начало подготовки';
  if (needsEligibilityReview) stageTitle = 'Повторная проверка участия';
  else if (completed >= safeTasks.length && safeTasks.length > 0) stageTitle = 'Базовая подготовка завершена';
  else if (completed > 0 && stageTask?.id === 'official') stageTitle = 'Финальная сверка';
  else if (completed > 0) stageTitle = 'Подготовка к подаче';

  const target = actionTask ? PREPARATION_TARGETS[actionTask.id] || { section: 'preparation', icon: 'clipboard' } : { section: 'preparation', icon: 'clipboard' };
  let title = actionTask?.title || 'Базовый план пройден';
  let description = actionTask?.detail || 'Вы отметили базовые действия. Перед подачей заявки повторно сверьте актуальные инструкции выбранного цикла.';
  if (needsEligibilityReview) {
    title = 'Перепроверьте результат участия';
    description = eligibilityStatus === 'fail'
      ? 'Последняя сохранённая проверка выявила возможное несоответствие. Проверьте ответы и сверяйте условия с официальными инструкциями; результат DV Navigator не является решением Госдепартамента.'
      : 'Последняя сохранённая проверка требует ручной оценки. Проверьте ответы, выбранный цикл и официальные инструкции перед дальнейшими действиями.';
  } else if (isComplete) {
    description = 'Базовый список отмечен полностью. Это не подтверждает отправку заявки или выполнение всех официальных условий — перед подачей перепроверьте инструкции выбранного цикла.';
  } else if (eligibilityStatus === 'pass' && actionTask?.id !== 'eligibility') {
    description += ' Предварительная оценка по сохранённым ответам положительная, но окончательное соответствие определяется только по официальным требованиям.';
  }

  const total = safeTasks.length;
  return {
    type: 'preparation',
    eyebrow: 'ВАШ МАРШРУТ DV',
    stageLabel: stageTitle,
    stageTitle,
    title,
    description,
    completed,
    total,
    progress: percentage(completed, total),
    targetSection: target.section,
    targetTab: null,
    buttonLabel: actionTask ? 'Перейти к шагу' : 'Открыть мой план',
    icon: target.icon,
  };
}

export function buildWinnerJourney({ stage = 'selected', stageOptions = [], groups = {}, completedTaskIds = [] } = {}) {
  const safeStage = Object.hasOwn(WINNER_STAGE_START, stage) ? stage : 'selected';
  const startSection = WINNER_STAGE_START[safeStage];
  const startIndex = WINNER_SECTION_ORDER.indexOf(startSection);
  const activeSections = WINNER_SECTION_ORDER.slice(Math.max(0, startIndex));
  const completedSet = new Set(Array.isArray(completedTaskIds) ? completedTaskIds.filter((id) => typeof id === 'string') : []);
  const activeTasks = activeSections.flatMap((sectionId) => {
    const items = Array.isArray(groups?.[sectionId]?.items) ? groups[sectionId].items : [];
    return items.filter((item) => item && typeof item.id === 'string').map((item) => ({ ...item, sectionId }));
  });
  const completed = activeTasks.filter((task) => completedSet.has(task.id)).length;
  const nextTask = activeTasks.find((task) => !completedSet.has(task.id)) || null;
  const total = activeTasks.length;
  const targetTab = nextTask?.sectionId || activeSections[activeSections.length - 1] || 'overview';
  const stageLabel = stageOptions.find((item) => item.value === safeStage)?.label || 'Этап после отбора';
  const targetTitle = groups?.[targetTab]?.title || 'Winner Center';
  const stageTitle = 'Winner Center · ' + stageLabel;

  return {
    type: 'winner',
    eyebrow: 'ВАШ МАРШРУТ · ПОСЛЕ ОТБОРА',
    stageLabel,
    stageTitle,
    title: nextTask?.title || 'Отмеченные этапы пройдены',
    description: nextTask
      ? nextTask.detail + ' Этап указан в вашем профиле; отметки в приложении не являются подтверждением со стороны Госдепартамента.'
      : 'Вы отметили все действия текущего этапа и следующих разделов. Продолжайте проверять сообщения и инструкции Госдепартамента по своему делу.',
    completed,
    total,
    progress: percentage(completed, total),
    targetSection: 'winner',
    targetTab,
    buttonLabel: 'Открыть ' + targetTitle,
    icon: WINNER_SECTION_ICONS[targetTab] || 'award',
  };
}
