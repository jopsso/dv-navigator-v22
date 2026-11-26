export const WINNER_SECTIONS = [
  { id: 'overview', label: 'Обзор' },
  { id: 'ds260', label: 'DS-260' },
  { id: 'documents', label: 'Документы' },
  { id: 'medical', label: 'Медосмотр' },
  { id: 'interview', label: 'Интервью' },
  { id: 'after', label: 'После интервью' },
];

export const WINNER_STAGE_OPTIONS = [
  { value: 'selected', label: 'Отбор отображается в ESC' },
  { value: 'ds260_in_progress', label: 'Готовлю DS-260' },
  { value: 'ds260_submitted', label: 'DS-260 отправлена' },
  { value: 'waiting', label: 'Ожидаю дальнейших инструкций / интервью' },
  { value: 'interview_scheduled', label: 'Интервью назначено' },
  { value: 'interview_completed', label: 'Интервью пройдено' },
  { value: 'visa_issued', label: 'Виза выдана' },
];

export const WINNER_TASK_GROUPS = {
  overview: {
    eyebrow: 'ПЕРВЫЕ ДЕЙСТВИЯ',
    title: 'Проверьте исходные данные',
    description: 'Начните с подтверждения отбора и инструкций именно для вашего программного года.',
    notice: 'Отбор означает только возможность дальнейшего рассмотрения. Он не гарантирует назначение интервью или выдачу визы.',
    sources: [
      { label: 'Entrant Status Check', url: 'https://dvprogram.state.gov/' },
      { label: 'Официальная страница If Selected', url: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-if-you-are-selected.html' },
    ],
    items: [
      { id: 'winner_verify_esc', title: 'Проверить результат непосредственно в Entrant Status Check', detail: 'Госдепартамент сообщает об отборе через E-DV / Entrant Status Check. Не доверяйте письмам или сообщениям, которые утверждают, что вы выиграли.', note: 'Официальный сайт проверки: dvprogram.state.gov.' },
      { id: 'winner_read_cycle_instructions', title: 'Открыть инструкции своего цикла DV', detail: 'Сверьте сроки, этапы, требования и сообщения для конкретного программного года. Не переносите автоматически требования другого цикла.' },
      { id: 'winner_keep_numbers_offline', title: 'Сохранить case number и confirmation number в защищённом месте', detail: 'Эти номера нужны для официальных систем. Не вводите и не храните их в DV Navigator.' },
      { id: 'winner_track_visa_bulletin', title: 'Проверять Visa Bulletin и доступность номера визы', detail: 'Наличие отбора само по себе не означает, что номер визы доступен или интервью уже назначено.' },
    ],
  },
  ds260: {
    eyebrow: 'ШАГ 1 · ИММИГРАЦИОННАЯ АНКЕТА',
    title: 'Подготовка и отправка DS-260',
    description: 'Основной заявитель и каждый член семьи, который обращается за DV-визой, заполняют отдельную DS-260.',
    notice: 'Не отправляйте форму на основании подсказок приложения без проверки всех ответов по вашим документам. Если после первоначальной заявки изменился состав семьи, изучите официальные инструкции по добавлению членов семьи.',
    sources: [
      { label: 'Открыть CEAC / DS-260', url: 'https://ceac.state.gov/IV/Login.aspx' },
      { label: 'Официальные инструкции по DS-260', url: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-if-you-are-selected/diversity-visa-submit-your-iv-and-alien-registration-application.html' },
    ],
    items: [
      { id: 'ds260_principal', title: 'Заполнить DS-260 основного заявителя', detail: 'Используйте официальную систему CEAC. DV Navigator не собирает ответы DS-260 и не отправляет форму за вас.' },
      { id: 'ds260_derivatives', title: 'Заполнить отдельную DS-260 для каждого сопровождающего члена семьи', detail: 'Каждый член семьи, который обращается за DV-визой, должен иметь свою форму.' },
      { id: 'ds260_match_records', title: 'Сверить имена, даты, адреса и семейные сведения с документами', detail: 'Проверьте написание имён и даты по паспортам, свидетельствам и другим официальным документам.' },
      { id: 'ds260_family_changes', title: 'Проверить изменения семейных обстоятельств после подачи заявки', detail: 'Брак или рождение ребёнка после первоначальной заявки могут потребовать добавления членов семьи в дело и подтверждающих документов.', applicability: true, note: 'Ошибки при указании существовавшего супруга или детей в первоначальной заявке могут повлиять на право всей семьи на визу.' },
      { id: 'ds260_case_number_submit', title: 'На странице Sign and Submit повторно ввести case number без ведущих нулей', detail: 'Госдепартамент указывает, что на этой странице номер вводится без нулей после буквенного кода региона. Сверьте пример и формат с актуальной инструкцией CEAC.' },
      { id: 'ds260_confirmation', title: 'Сохранить и распечатать DS-260 Confirmation Page', detail: 'Подтверждение нужно принести на визовое интервью. Не загружайте его в DV Navigator.' },
    ],
  },
  documents: {
    eyebrow: 'ШАГ 2 · ГРАЖДАНСКИЕ ДОКУМЕНТЫ',
    title: 'Подготовка документов',
    description: 'Точный список зависит от вашей истории, возраста, страны выдачи документов и инструкций консульства.',
    notice: 'Для DV-2024 и последующих циклов Госдепартамент указывает, что документы не нужно отправлять в KCC заранее без соответствующей инструкции. После обработки DS-260 следуйте полученным указаниям. Не отправляйте оригиналы почтой.',
    sources: [
      { label: 'Список Supporting Documents для DV', url: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-if-you-are-selected/diversity-visa-prepare-supporting-documents.html' },
      { label: 'Reciprocity / Civil Documents по странам', url: 'https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/reciprocity-and-civil-documents-by-country.html' },
    ],
    items: [
      { id: 'doc_birth_certificate', title: 'Проверить свидетельство о рождении каждого заявителя', detail: 'Сверьте требуемый формат и орган выдачи в таблице Reciprocity. Госдепартамент обычно требует полную форму с датой и местом рождения, а также данными родителей.' },
      { id: 'doc_passport_copy', title: 'Подготовить копию биографической страницы паспорта каждого заявителя', detail: 'Не отправляйте оригинал паспорта в KCC. Оригинал и копия потребуются в соответствии с инструкциями интервью.' },
      { id: 'doc_police_certificates', title: 'Проверить, какие справки о несудимости требуются', detail: 'Правила зависят от возраста и стран проживания. Для заявителей от 16 лет применяются критерии Госдепартамента; проверяйте каждую страну по Reciprocity.', applicability: true, note: 'Не заказывайте справки наугад: список и доступность документов различаются по странам.' },
      { id: 'doc_court_records', title: 'Подготовить судебные и тюремные документы, если применимо', detail: 'Для осуждений могут требоваться заверенные копии судебных и тюремных записей, включая решение и назначенное наказание.', applicability: true },
      { id: 'doc_military_records', title: 'Проверить необходимость военных документов', detail: 'Если заявитель проходил военную службу, проверьте страновые требования к военным документам.', applicability: true },
      { id: 'doc_marriage_family', title: 'Подготовить документы о браке, разводе, смерти супруга, усыновлении или опеке', detail: 'Применяется в зависимости от семейной истории и состава заявителей.', applicability: true },
      { id: 'doc_translation', title: 'Проверить перевод и требования к оригиналам / заверенным копиям', detail: 'Требования к переводу и документам проверяйте в Reciprocity и инструкциях конкретного консульства.' },
      { id: 'doc_kcc_instructions', title: 'Следовать персональным инструкциям KCC о передаче документов', detail: 'Не отправляйте документы в KCC по почте без прямого указания. Сначала дождитесь инструкций по вашему циклу и делу.' },
    ],
  },
  medical: {
    eyebrow: 'ШАГ 3 · МЕДИЦИНСКОЕ ОБСЛЕДОВАНИЕ',
    title: 'Подготовка к медосмотру',
    description: 'Медицинское обследование для иммиграционной визы проводится уполномоченным panel physician, назначенным для консульского округа.',
    notice: 'Не записывайтесь к обычному врачу вместо panel physician. Медосмотр нужно завершить до назначенного интервью; сроки и список врачей проверяются в инструкциях конкретного посольства или консульства.',
    sources: [
      { label: 'DV: Prepare for the Interview', url: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-interview/diversity-visa-prepare-for-interview.html' },
      { label: 'Medical Examination FAQs', url: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/the-immigrant-visa-process/step-10-prepare-for-the-interview/medical-examination-faqs.html' },
      { label: 'Vaccination Requirements', url: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/vaccinations.html' },
    ],
    items: [
      { id: 'medical_find_panel', title: 'Найти panel physician, одобренного вашим консульством', detail: 'Используйте официальный список врачей для места интервью. Результаты врача, не уполномоченного для этого процесса, могут не принять.' },
      { id: 'medical_each_applicant', title: 'Запланировать обследование для каждого заявителя', detail: 'Каждый член семьи, обращающийся за иммиграционной визой, должен пройти требуемое медицинское обследование.' },
      { id: 'medical_vaccines', title: 'Подготовить имеющиеся записи о прививках и медицинские документы', detail: 'Возьмите доступные записи; panel physician определит, какие вакцинации требуются или подходят с учётом возраста и обстоятельств.' },
      { id: 'medical_complete_before_interview', title: 'Завершить обследование до даты интервью', detail: 'Запишитесь заблаговременно и проверьте сроки, которые указывает конкретная клиника и консульство.' },
      { id: 'medical_envelope', title: 'Не вскрывать запечатанный медицинский конверт, если его выдали', detail: 'Некоторые клиники отправляют результаты электронно. Если вам выдали запечатанный конверт, оставьте его закрытым и следуйте инструкциям консульства.' },
    ],
  },
  interview: {
    eyebrow: 'ШАГ 4 · КОНСУЛЬСКОЕ ИНТЕРВЬЮ',
    title: 'Подготовка к интервью',
    description: 'Проверьте назначение в Entrant Status Check и инструкции именно того посольства или консульства, где будет проходить интервью.',
    notice: 'Интервью назначается только при наличии визового номера и после обработки DS-260. Не ориентируйтесь на чужую дату интервью или город.',
    sources: [
      { label: 'DV Interview', url: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-interview.html' },
      { label: 'Prepare for the Interview', url: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-interview/diversity-visa-prepare-for-interview.html' },
      { label: 'Applicant Interview', url: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-interview/diversity-visa-applicant-interview.html' },
    ],
    items: [
      { id: 'interview_appointment', title: 'Проверить дату, время и место интервью в Entrant Status Check', detail: 'Сохраните или распечатайте официальное уведомление о назначении.' },
      { id: 'interview_local_rules', title: 'Прочитать инструкции конкретного посольства или консульства', detail: 'Проверьте местные правила регистрации, курьерской доставки, оплаты и дополнительные документы.' },
      { id: 'interview_ds260', title: 'Распечатать DS-260 Confirmation Page для каждого заявителя', detail: 'Госдепартамент указывает, что страницу подтверждения нужно принести на интервью.' },
      { id: 'interview_passports', title: 'Проверить действительность паспортов всех заявителей', detail: 'Официальная инструкция для интервью указывает паспорт, действительный не менее шести месяцев после предполагаемой даты въезда, если не применяется исключение.' },
      { id: 'interview_photos', title: 'Подготовить две одинаковые цветные фотографии для каждого заявителя', detail: 'Проверьте актуальный формат и фотоинструкции консульства.' },
      { id: 'interview_originals', title: 'Собрать оригиналы или заверенные копии гражданских документов и переводы', detail: 'Подготовьте документы каждого члена семьи и любые дополнительные документы, указанные консульством.' },
      { id: 'interview_education_work', title: 'Подготовить подтверждение образования или квалифицирующего стажа основного заявителя', detail: 'Возьмите подтверждения, соответствующие основанию квалификации по DV.', applicability: true },
      { id: 'interview_family_attendance', title: 'Уточнить, кто из членов семьи должен явиться на интервью', detail: 'Обычно заявители, которые вместе оформляют DV-визы, должны участвовать; для раздельного въезда уточните процедуру у консульства.', applicability: true },
    ],
  },
  after: {
    eyebrow: 'ШАГ 5 · ПОСЛЕ ИНТЕРВЬЮ',
    title: 'Что делать после интервью',
    description: 'Результат и дальнейшие действия определяются консульским сотрудником. Следуйте именно выданным вам инструкциям.',
    notice: 'Не покупайте невозвратные билеты, не увольняйтесь и не продавайте имущество до получения иммиграционной визы. Сам факт интервью или административной обработки не означает одобрение.',
    sources: [
      { label: 'DV: After the Interview', url: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-interview/diversity-visa-after-the-interview.html' },
      { label: 'USCIS Immigrant Fee', url: 'https://www.uscis.gov/forms/filing-fees/uscis-immigrant-fee' },
    ],
    items: [
      { id: 'after_check_outcome', title: 'Зафиксировать результат, сообщённый консульским сотрудником', detail: 'Это может быть одобрение, отказ или необходимость дальнейшей административной обработки.' },
      { id: 'after_review_visa', title: 'При получении паспорта с визой проверить все напечатанные данные', detail: 'Если есть ошибка в имени или другой информации, немедленно свяжитесь с выдавшим визу консульством.' , applicability: true },
      { id: 'after_sealed_packet', title: 'Сохранить запечатанный иммиграционный пакет закрытым, если он выдан', detail: 'Не открывайте пакет. Следуйте инструкциям для предъявления при прибытии в США.', applicability: true },
      { id: 'after_fee', title: 'Проверить USCIS Immigrant Fee и оплатить её до поездки, если она требуется', detail: 'Проверьте актуальные правила, исключения и порядок оплаты на сайте USCIS.', applicability: true },
      { id: 'after_expiry', title: 'Проверить срок действия визы и планировать въезд до даты окончания', detail: 'Въехать нужно не позднее даты окончания, указанной в визе. Виза сама по себе не гарантирует допуск: окончательное решение о допуске принимает CBP на границе.', applicability: true },
      { id: 'after_travel_wait', title: 'Не предпринимать необратимых действий до получения визы', detail: 'Не оформляйте невозвратные поездки, не продавайте жильё и не увольняйтесь до фактического получения визы.' },
    ],
  },
};

export const WINNER_ALL_TASKS = Object.values(WINNER_TASK_GROUPS).flatMap(group => group.items);

export function getWinnerProgress(completedKeys = [], items = WINNER_ALL_TASKS) {
  const completed = new Set(completedKeys);
  const total = items.length;
  const done = items.reduce((count, item) => count + (completed.has(item.id) ? 1 : 0), 0);
  return { completed: done, total, percent: total ? Math.round((done / total) * 100) : 0 };
}
