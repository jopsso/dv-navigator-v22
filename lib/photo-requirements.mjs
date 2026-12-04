export const PHOTO_MAX_BYTES = 240_000;
export const PHOTO_MIN_BYTES = Math.ceil((600 * 600 * 3) / 20);
export const PHOTO_MAX_DECODE_BYTES = 25 * 1024 * 1024;

// Versioned snapshot of the current U.S. Department of State DV-entry photo rules.
// "verifiedOn" records when the source pages were checked; it is not a publication date.
export const PHOTO_DV_REQUIREMENTS = Object.freeze({
  version: 'DV-ENTRY-PHOTO-2026-12-02',
  verifiedOn: '2026-12-02',
  digitalImage: Object.freeze({
    width: 600,
    height: 600,
    maxBytes: PHOTO_MAX_BYTES,
    maxCompressionRatio: 20,
    minimumBytesForCompressionRatio: PHOTO_MIN_BYTES,
    colorDepthBits: 24,
    colorSpace: 'sRGB',
  }),
  composition: Object.freeze({
    headHeightMinPct: 50,
    headHeightMaxPct: 69,
    eyeLineFromBottomMinPct: 56,
    eyeLineFromBottomMaxPct: 69,
    eyeLineFromTopMinPct: 31,
    eyeLineFromTopMaxPct: 44,
    targetHeadHeightPct: 60,
    targetEyeLineFromTopPct: 38,
  }),
  photoAgeMonths: 6,
  sourceUrls: Object.freeze([
    'https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos.html',
    'https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/photo-composition-template.html',
    'https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/digital-image-requirements.html',
    'https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/frequently-asked-questions.html',
  ]),
});

export const PHOTO_MANUAL_CHECKS = [
  { id: 'recent', title: 'Фотография сделана в течение последних 6 месяцев', detail: 'Она должна отражать вашу текущую внешность.' },
  { id: 'background', title: 'Фон белый или почти белый', detail: 'Фон однотонный; на лице и фоне нет заметных теней.' },
  { id: 'front', title: 'Лицо полностью обращено к камере', detail: 'Снимок анфас, лицо расположено по центру.' },
  { id: 'expression', title: 'Нейтральное выражение, оба глаза открыты', detail: 'Не используйте профиль, гримасы или прищур.' },
  { id: 'head-size', title: 'Высота головы занимает 50–69% высоты кадра', detail: 'Измеряется от макушки до нижней точки подбородка.' },
  { id: 'eye-line', title: 'Уровень глаз находится в диапазоне 56–69%', detail: 'Ориентируйтесь на официальный шаблон композиции.' },
  { id: 'glasses', title: 'Нет очков, наушников и предметов, закрывающих лицо', detail: 'Слуховые аппараты обычно допускаются; для медицинского исключения по очкам действуют особые условия.' },
  { id: 'attire', title: 'Обычная повседневная одежда', detail: 'Религиозный головной убор допускается, если носится ежедневно и не закрывает лицо.' },
  { id: 'unaltered', title: 'Внешность не изменена цифровой обработкой', detail: 'Не используйте ретушь и AI-редактирование, меняющее внешность.' },
  { id: 'quality', title: 'Фото чёткое и равномерно освещённое', detail: 'Проверьте резкость глаз, отсутствие пересвета, сильных теней и смаза.' },
];
