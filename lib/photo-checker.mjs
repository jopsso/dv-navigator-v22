export const PHOTO_MAX_BYTES = 240_000;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** Check file-level requirements for a Diversity Visa entry image. */
export function evaluatePhotoMetadata({ jpegSignature, sizeBytes, width, height, readable }) {
  const checks = [
    {
      id: 'format',
      label: 'Формат JPEG (.jpg)',
      passed: Boolean(jpegSignature),
      detail: jpegSignature ? 'Файл распознан как JPEG.' : 'Нужен настоящий JPEG-файл с расширением .jpg или .jpeg.',
    },
    {
      id: 'size',
      label: 'Размер файла не превышает 240 kB',
      passed: Number.isFinite(sizeBytes) && sizeBytes > 0 && sizeBytes <= PHOTO_MAX_BYTES,
      detail: Number.isFinite(sizeBytes) && sizeBytes > 0 && sizeBytes <= PHOTO_MAX_BYTES
        ? (sizeBytes / 1000).toFixed(1) + ' kB — в пределах ограничения.'
        : 'Размер ' + (Math.max(0, Number(sizeBytes) || 0) / 1000).toFixed(1) + ' kB. Допускается не более 240 kB.',
    },
    {
      id: 'dimensions',
      label: 'Размер изображения ровно 600 × 600 px',
      passed: Boolean(readable) && width === 600 && height === 600,
      detail: !readable
        ? 'Не удалось прочитать изображение. Сохраните файл повторно как JPEG.'
        : width === 600 && height === 600
          ? 'Размер изображения соответствует DV-требованию.'
          : 'Обнаружен размер ' + (width || 'неизвестно') + ' × ' + (height || 'неизвестно') + ' px; для DV-заявки требуется 600 × 600 px.',
    },
  ];
  const passedCount = checks.filter((item) => item.passed).length;
  return { checks, passedCount, technicalStatus: passedCount === checks.length ? 'pass' : 'fail' };
}

/**
 * Calculate local image metrics. Corner sampling is only a background heuristic;
 * it is not a segmentation model and cannot guarantee a compliant background.
 */
export function analyzePhotoPixels(image, landmarks = null) {
  if (typeof document === 'undefined' || !image) throw new Error('Для анализа изображения нужен браузер.');
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  if (!sourceWidth || !sourceHeight) throw new Error('Не удалось определить размеры изображения.');

  const scale = Math.min(1, 280 / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(2, Math.round(sourceWidth * scale));
  const height = Math.max(2, Math.round(sourceHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
  if (!context) throw new Error('Браузер не поддерживает анализ изображения.');
  context.drawImage(image, 0, 0, width, height);

  const data = context.getImageData(0, 0, width, height).data;
  const luma = new Float32Array(width * height);
  let sum = 0;
  let sumSquares = 0;
  let darkClipped = 0;
  let lightClipped = 0;
  let edgeSum = 0;
  let edgeSquares = 0;
  let edgeSaturation = 0;
  let edgeDark = 0;
  let edgeCount = 0;
  const cornerStats = [];
  const cornerSizeX = Math.max(2, Math.floor(width * 0.12));
  const cornerSizeY = Math.max(2, Math.floor(height * 0.12));
  const corners = [
    [0, 0], [width - cornerSizeX, 0],
    [0, height - cornerSizeY], [width - cornerSizeX, height - cornerSizeY],
  ];

  for (let offset = 0, index = 0; offset < data.length; offset += 4, index += 1) {
    const x = index % width;
    const y = Math.floor(index / width);
    const red = data[offset];
    const green = data[offset + 1];
    const blue = data[offset + 2];
    const value = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    luma[index] = value;
    sum += value;
    sumSquares += value * value;
    if (value < 18) darkClipped += 1;
    if (value > 248) lightClipped += 1;

    const isEdge = x < width * 0.09 || x >= width * 0.91 || y < height * 0.09 || y >= height * 0.91;
    if (isEdge) {
      edgeSum += value;
      edgeSquares += value * value;
      edgeSaturation += Math.max(red, green, blue) - Math.min(red, green, blue);
      if (value < 150) edgeDark += 1;
      edgeCount += 1;
    }
  }

  const count = width * height;
  const brightness = sum / count;
  const contrast = Math.sqrt(Math.max(0, sumSquares / count - brightness * brightness));

  let laplacianSum = 0;
  let laplacianSquares = 0;
  let laplacianCount = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const laplacian = luma[i - 1] + luma[i + 1] + luma[i - width] + luma[i + width] - 4 * luma[i];
      laplacianSum += laplacian;
      laplacianSquares += laplacian * laplacian;
      laplacianCount += 1;
    }
  }
  const laplacianMean = laplacianCount ? laplacianSum / laplacianCount : 0;
  const sharpness = laplacianCount
    ? Math.max(0, laplacianSquares / laplacianCount - laplacianMean * laplacianMean)
    : 0;

  for (const [startX, startY] of corners) {
    let localSum = 0;
    let localCount = 0;
    for (let y = startY; y < startY + cornerSizeY; y += 1) {
      for (let x = startX; x < startX + cornerSizeX; x += 1) {
        localSum += luma[y * width + x];
        localCount += 1;
      }
    }
    cornerStats.push(localSum / Math.max(1, localCount));
  }

  let faceBrightness = null;
  let faceLightDifference = null;
  if (Array.isArray(landmarks) && landmarks.length >= 455) {
    const top = landmarks[10];
    const chin = landmarks[152];
    const cheekLeft = landmarks[234];
    const cheekRight = landmarks[454];
    if ([top, chin, cheekLeft, cheekRight].every(Boolean)) {
      const faceTop = Math.max(0, Math.min(top.y, chin.y));
      const faceBottom = Math.min(1, Math.max(top.y, chin.y));
      const faceLeft = Math.max(0, Math.min(cheekLeft.x, cheekRight.x));
      const faceRight = Math.min(1, Math.max(cheekLeft.x, cheekRight.x));
      const midX = (faceLeft + faceRight) / 2;
      const startX = Math.max(0, Math.floor((faceLeft + (faceRight - faceLeft) * 0.16) * width));
      const endX = Math.min(width, Math.ceil((faceRight - (faceRight - faceLeft) * 0.16) * width));
      const startY = Math.max(0, Math.floor((faceTop + (faceBottom - faceTop) * 0.24) * height));
      const endY = Math.min(height, Math.ceil((faceBottom - (faceBottom - faceTop) * 0.1) * height));
      let leftSum = 0, rightSum = 0, leftCount = 0, rightCount = 0;
      for (let y = startY; y < endY; y += 1) {
        for (let x = startX; x < endX; x += 1) {
          const value = luma[y * width + x];
          if (x / width < midX) { leftSum += value; leftCount += 1; }
          else { rightSum += value; rightCount += 1; }
        }
      }
      if (leftCount && rightCount) {
        const leftMean = leftSum / leftCount;
        const rightMean = rightSum / rightCount;
        faceBrightness = (leftMean + rightMean) / 2;
        faceLightDifference = Math.abs(leftMean - rightMean);
      }
    }
  }

  return {
    brightness,
    contrast,
    sharpness,
    backgroundBrightness: brightness,
    backgroundSpread: Math.max(...cornerStats) - Math.min(...cornerStats),
    backgroundSaturation: edgeCount ? edgeSaturation / edgeCount : 0,
    edgeBackgroundBrightness: edgeCount ? edgeSum / edgeCount : 0,
    edgeBackgroundSpread: edgeCount
      ? Math.sqrt(Math.max(0, edgeSquares / edgeCount - (edgeSum / edgeCount) ** 2))
      : 0,
    edgeBackgroundDarkRatio: edgeCount ? edgeDark / edgeCount : 0,
    clippedDarkRatio: darkClipped / count,
    clippedLightRatio: lightClipped / count,
    faceBrightness,
    faceLightDifference,
  };
}

function blendshapeScores(blendshapes) {
  const categories = Array.isArray(blendshapes)
    ? blendshapes
    : Array.isArray(blendshapes?.categories) ? blendshapes.categories : [];
  return Object.fromEntries(categories.map((item) => [item.categoryName, Number(item.score) || 0]));
}

/** Build cautious computer-vision signals from face landmarks and pixel metrics. */
export function evaluatePhotoVisual({
  faceDetectionAvailable = false,
  faceCount = 0,
  landmarks = null,
  blendshapes = [],
  pixelMetrics = null,
} = {}) {
  const checks = [];
  const add = (id, label, status, detail) => checks.push({ id, label, status, detail });

  if (!faceDetectionAvailable) {
    add('face-detection', 'Распознавание лица', 'unknown', 'AI-модель не загрузилась. Сверьте положение лица вручную по официальному шаблону.');
  } else if (faceCount === 0) {
    add('face-detection', 'Распознавание лица', 'warning', 'Лицо не распознано. Попробуйте более чёткий снимок анфас.');
  } else if (faceCount > 1) {
    add('face-detection', 'В кадре только один заявитель', 'warning', 'Обнаружено несколько лиц. Для DV нужен отдельный снимок каждого заявителя.');
  } else if (!Array.isArray(landmarks) || landmarks.length < 264) {
    add('face-detection', 'Распознавание лица', 'unknown', 'Лицо найдено, но ориентиров для проверки композиции недостаточно.');
  } else {
    add('face-detection', 'В кадре обнаружено одно лицо', 'pass', 'Обнаружено одно лицо. Геометрические измерения являются ориентировочными.');

    const top = landmarks[10];
    const chin = landmarks[152];
    const eyeLeft = landmarks[33];
    const eyeRight = landmarks[263];
    const cheekLeft = landmarks[234];
    const cheekRight = landmarks[454];
    const nose = landmarks[1];

    if ([top, chin, eyeLeft, eyeRight, cheekLeft, cheekRight, nose].every(Boolean)) {
      const landmarkFaceHeightPct = (chin.y - top.y) * 100;
      const eyeY = (eyeLeft.y + eyeRight.y) / 2;
      const eyeHeightPct = (1 - eyeY) * 100;
      const eyeMidX = (eyeLeft.x + eyeRight.x) / 2;
      const faceWidth = Math.abs(cheekRight.x - cheekLeft.x);
      const faceCenterX = (cheekLeft.x + cheekRight.x) / 2;
      const centeringOffset = Math.abs(faceCenterX - 0.5);
      const noseOffset = faceWidth > 0 ? Math.abs(nose.x - eyeMidX) / faceWidth : 1;
      const rollDegrees = Math.abs(Math.atan2(eyeRight.y - eyeLeft.y, eyeRight.x - eyeLeft.x) * 180 / Math.PI);

      add(
        'head-size',
        'Полная высота головы с волосами — 50–69%',
        landmarkFaceHeightPct < 46 || landmarkFaceHeightPct > 73 ? 'warning' : 'unknown',
        'Модель оценила область от лба до подбородка примерно в ' + landmarkFaceHeightPct.toFixed(1) + '%. Она не определяет верх волос, поэтому не может подтвердить официальный диапазон 50–69%. Сверьте макушку вручную.'
      );
      add(
        'eye-line',
        'Уровень глаз — ориентир 56–69%',
        eyeHeightPct >= 56 && eyeHeightPct <= 69 ? 'pass' : 'warning',
        'Ориентировочно ' + eyeHeightPct.toFixed(1) + '% от нижнего края кадра; официальный диапазон — 56–69%.'
      );
      add(
        'centering',
        'Лицо расположено по центру',
        centeringOffset <= 0.045 ? 'pass' : 'warning',
        centeringOffset <= 0.045
          ? 'Горизонтальное положение лица близко к центру.'
          : 'Центр лица смещён примерно на ' + Math.round(centeringOffset * 100) + '% ширины кадра. Выровняйте лицо по центру.'
      );
      add(
        'frontal',
        'Положение головы и наклон',
        noseOffset <= 0.1 && rollDegrees <= 4 ? 'pass' : 'warning',
        (noseOffset <= 0.1 ? 'Лицо близко к анфас' : 'Возможен поворот головы')
          + '; наклон линии глаз — ' + rollDegrees.toFixed(1) + '°. Смотрите прямо в объектив.'
      );

      const shapes = blendshapeScores(blendshapes);
      const hasEyeSignal = 'eyeBlinkLeft' in shapes || 'eyeBlinkRight' in shapes;
      const hasExpressionSignal = 'mouthSmileLeft' in shapes || 'mouthSmileRight' in shapes || 'jawOpen' in shapes;
      const blink = Math.max(shapes.eyeBlinkLeft || 0, shapes.eyeBlinkRight || 0);
      const smile = Math.max(shapes.mouthSmileLeft || 0, shapes.mouthSmileRight || 0);
      const jawOpen = shapes.jawOpen || 0;
      add(
        'eyes',
        'Глаза открыты',
        hasEyeSignal ? (blink < 0.32 ? 'pass' : 'warning') : 'unknown',
        hasEyeSignal
          ? (blink < 0.32 ? 'Модель не обнаружила явного сигнала закрытых глаз.' : 'Возможен прищур или закрытые глаза. Сделайте новый кадр с открытыми глазами.')
          : 'Модель не смогла надёжно оценить открытость глаз.'
      );
      add(
        'expression',
        'Нейтральное выражение лица',
        hasExpressionSignal ? (smile < 0.34 && jawOpen < 0.3 ? 'pass' : 'warning') : 'unknown',
        hasExpressionSignal
          ? (smile < 0.34 && jawOpen < 0.3 ? 'Нет выраженного сигнала улыбки или открытого рта.' : 'Возможно выражение не нейтральное. Расслабьте лицо и закройте рот.')
          : 'Выражение лица не удалось надёжно классифицировать.'
      );
    } else {
      add('composition', 'Измерение композиции', 'unknown', 'Не удалось получить все ориентиры лица.');
    }
  }

  if (pixelMetrics) {
    const edgeBrightness = Number.isFinite(pixelMetrics.edgeBackgroundBrightness)
      ? pixelMetrics.edgeBackgroundBrightness
      : pixelMetrics.backgroundBrightness;
    const edgeSpread = Number.isFinite(pixelMetrics.edgeBackgroundSpread)
      ? pixelMetrics.edgeBackgroundSpread
      : pixelMetrics.backgroundSpread;
    const backgroundOkay = edgeBrightness >= 205
      && edgeSpread <= 34
      && pixelMetrics.backgroundSaturation <= 42
      && (!Number.isFinite(pixelMetrics.edgeBackgroundDarkRatio) || pixelMetrics.edgeBackgroundDarkRatio <= 0.12);
    add(
      'background',
      'Светлый и относительно равномерный фон',
      backgroundOkay ? 'pass' : 'warning',
      backgroundOkay
        ? 'Краевые зоны выглядят светлыми и достаточно равномерными. Это автоматическая эвристика, а не распознавание всего фона.'
        : 'Краевые зоны могут быть серыми, цветными, неоднородными или затенёнными. Используйте ровный белый/почти белый фон без теней.'
    );
    add(
      'exposure',
      'Освещение и экспозиция',
      pixelMetrics.brightness >= 78 && pixelMetrics.brightness <= 222
        && pixelMetrics.clippedDarkRatio < 0.08 && pixelMetrics.clippedLightRatio < 0.08 ? 'pass' : 'warning',
      'Средняя яркость ' + Math.round(pixelMetrics.brightness) + '/255; проверены также доли слишком тёмных и пересвеченных пикселей.'
    );
    add(
      'sharpness',
      'Резкость изображения',
      pixelMetrics.sharpness >= 22 ? 'pass' : 'warning',
      pixelMetrics.sharpness >= 22
        ? 'Алгоритм не обнаружил сильного размытия. Дополнительно проверьте резкость глаз при увеличении.'
        : 'Возможна недостаточная резкость или смаз. Проверьте глаза и контуры лица при увеличении.'
    );
    add(
      'contrast',
      'Контраст изображения',
      pixelMetrics.contrast >= 18 && pixelMetrics.contrast <= 104 ? 'pass' : 'warning',
      'Оценка контраста: ' + Math.round(pixelMetrics.contrast) + '/255.'
    );
    if (Number.isFinite(pixelMetrics.faceBrightness) && Number.isFinite(pixelMetrics.faceLightDifference)) {
      const faceLightOkay = pixelMetrics.faceBrightness >= 72
        && pixelMetrics.faceBrightness <= 225
        && pixelMetrics.faceLightDifference <= 42;
      add(
        'face-light',
        'Равномерное освещение лица',
        faceLightOkay ? 'pass' : 'warning',
        'Оценка освещения центральной области лица: ' + Math.round(pixelMetrics.faceBrightness)
          + '/255; разница между левой и правой сторонами — ' + Math.round(pixelMetrics.faceLightDifference)
          + '. Проверьте отсутствие теней на лице.'
      );
    }
  }

  const passedCount = checks.filter((item) => item.status === 'pass').length;
  const warningCount = checks.filter((item) => item.status === 'warning').length;
  const unknownCount = checks.filter((item) => item.status === 'unknown').length;
  return {
    checks,
    passedCount,
    warningCount,
    unknownCount,
    visualStatus: warningCount > 0 || unknownCount > 0 ? 'review' : 'pass',
    faceDetectionAvailable,
    faceCount,
    landmarks: faceCount === 1 && Array.isArray(landmarks) ? landmarks : null,
  };
}


const PHOTO_CRITICAL_CHECKS = new Set([
  'face-detection',
  'head-size',
  'frontal',
  'eyes',
  'expression',
]);

const PHOTO_ACTION_GUIDANCE = {
  'face-detection': 'Переснимите кадр так, чтобы в нём был только один заявитель, лицо было полностью видно и направлено в объектив.',
  'head-size': 'Сверьте всю голову от макушки вместе с волосами до подбородка: она должна занимать 50–69% высоты кадра. Отметка AI показывает лоб, а не линию волос.',
  'eye-line': 'Измените кадрирование так, чтобы уровень глаз находился в пределах 56–69% высоты от нижнего края фотографии.',
  'centering': 'Сместите кадрирование по горизонтали, чтобы центр головы совпадал с центром фотографии.',
  'frontal': 'Посмотрите прямо в объектив, держите голову ровно и не поворачивайте лицо в сторону.',
  'eyes': 'Сделайте новый кадр с обоими открытыми глазами. Не используйте снимок в момент моргания.',
  'expression': 'Расслабьте лицо, не улыбайтесь и держите рот закрытым.',
  'background': 'Используйте ровный белый или почти белый фон без предметов, заметных теней и цветных участков.',
  'exposure': 'Переснимите при мягком равномерном освещении: избегайте пересвета и слишком тёмных участков.',
  'sharpness': 'Зафиксируйте телефон или камеру, сфокусируйтесь на глазах и переснимите без движения.',
  'contrast': 'Избегайте жёсткого света и сильной обработки; проверьте, что черты лица отчётливо видны.',
  'face-light': 'Повернитесь к мягкому источнику света, чтобы обе стороны лица были освещены примерно одинаково.',
};

/**
 * Turn raw computer-vision checks into a short, prioritized action plan.
 * Priority describes what to review first, not the probability of visa-photo acceptance.
 */
export function buildPhotoAnalysisInsights(report) {
  const checks = Array.isArray(report?.checks) ? report.checks : [];
  const warnings = checks.filter((item) => item?.status === 'warning');
  const unknown = checks.filter((item) => item?.status === 'unknown');
  const criticalWarnings = warnings.filter((item) => PHOTO_CRITICAL_CHECKS.has(item.id));

  const priority = !checks.length
    ? 'manual'
    : criticalWarnings.length
      ? 'high'
      : warnings.length
        ? 'medium'
        : unknown.length
          ? 'manual'
          : 'low';

  const copy = {
    high: {
      label: 'Сначала исправьте',
      headline: 'Есть важные замечания по лицу или позе',
      summary: 'Начните с пунктов ниже и повторите снимок или кадрирование. Остальные результаты пока не отменяют эти замечания.',
    },
    medium: {
      label: 'Есть что улучшить',
      headline: 'Проверьте качество и композицию',
      summary: 'AI нашёл параметры, которые стоит скорректировать до подготовки итогового JPEG.',
    },
    manual: {
      label: 'Нужна ручная сверка',
      headline: 'Часть требований нельзя подтвердить автоматически',
      summary: 'Проверьте отмеченные пункты вручную по официальному шаблону. Неопределённые значения не считаются пройденными.',
    },
    low: {
      label: 'Без замечаний AI',
      headline: 'Автоматическая проверка не выявила проблем',
      summary: 'Это хороший промежуточный результат, но перед отправкой всё равно выполните ручную проверку.',
    },
  }[priority];

  const orderedItems = checks
    .filter((item) => item?.status === 'warning' || item?.status === 'unknown')
    .sort((left, right) => {
      const rank = (item) => item.status === 'warning'
        ? (PHOTO_CRITICAL_CHECKS.has(item.id) ? 0 : 1)
        : 2;
      return rank(left) - rank(right);
    });

  const actions = orderedItems.slice(0, 3).map((item) => ({
    id: item.id,
    label: item.label || 'Дополнительная проверка',
    status: item.status,
    instruction: item.status === 'unknown' && !PHOTO_ACTION_GUIDANCE[item.id]
      ? 'AI не смог надёжно оценить этот пункт. Сверьте его вручную по официальному шаблону.'
      : PHOTO_ACTION_GUIDANCE[item.id] || item.detail || 'Повторите проверку этого параметра перед отправкой.',
  }));

  return {
    priority,
    priorityLabel: copy.label,
    headline: copy.headline,
    summary: copy.summary,
    passedCount: checks.filter((item) => item?.status === 'pass').length,
    warningCount: warnings.length,
    unknownCount: unknown.length,
    assessedCount: checks.filter((item) => item?.status === 'pass' || item?.status === 'warning').length,
    totalCount: checks.length,
    actions,
  };
}

/**
 * Combine file checks with the visual analysis of the final exported JPEG.
 * Unknown visual criteria stay visible instead of being treated as passes.
 */
export function buildPhotoExportAudit({
  technicalReport = null,
  visualReport = null,
  compressionRatio = null,
} = {}) {
  const technicalChecks = Array.isArray(technicalReport?.checks) ? technicalReport.checks : [];
  const visualChecks = Array.isArray(visualReport?.checks) ? visualReport.checks : [];
  const checks = [
    ...technicalChecks.map((item) => ({
      id: 'file-' + item.id,
      label: item.label,
      status: item.passed ? 'pass' : 'warning',
      detail: item.detail,
    })),
    ...visualChecks,
  ];

  if (!visualChecks.length) {
    checks.push({
      id: 'visual-review',
      label: 'Визуальная проверка готового файла',
      status: 'unknown',
      detail: 'Не удалось выполнить компьютерный анализ готового JPEG. Сверьте снимок вручную по официальному шаблону.',
    });
  }

  if (Number.isFinite(compressionRatio) && compressionRatio > 0) {
    const compressionOkay = compressionRatio <= 20;
    checks.push({
      id: 'jpeg-compression-ratio',
      label: 'Соотношение сжатия JPEG — не более 20:1',
      status: compressionOkay ? 'pass' : 'warning',
      detail: 'Расчётное соотношение для 24-bit sRGB: ' + compressionRatio.toFixed(1) + ':1. ' +
        (compressionOkay
          ? 'Оно не превышает опубликованный предел 20:1.'
          : 'Оно выше предела 20:1. Не используйте этот экспорт без повторной подготовки фото.'),
    });
  } else {
    checks.push({
      id: 'jpeg-compression-ratio',
      label: 'Соотношение сжатия JPEG',
      status: 'unknown',
      detail: 'Не удалось рассчитать соотношение сжатия готового JPEG.',
    });
  }

  const passedCount = checks.filter((item) => item.status === 'pass').length;
  const warningCount = checks.filter((item) => item.status === 'warning').length;
  const unknownCount = checks.filter((item) => item.status === 'unknown').length;
  const technicalStatus = technicalReport?.technicalStatus === 'pass' ? 'pass' : 'fail';
  const finalStatus = technicalStatus !== 'pass' || warningCount > 0
    ? 'warning'
    : unknownCount > 0 ? 'review' : 'pass';

  return {
    checks,
    passedCount,
    warningCount,
    unknownCount,
    technicalStatus,
    finalStatus,
  };
}

/** Plan a square crop using eye-line and approximate head height. */
export function getPhotoCropPlan(landmarks, width, height) {
  if (!Array.isArray(landmarks) || landmarks.length < 455 || !width || !height) return null;
  const top = landmarks[10];
  const chin = landmarks[152];
  const eyeLeft = landmarks[33];
  const eyeRight = landmarks[263];
  const cheekLeft = landmarks[234];
  const cheekRight = landmarks[454];
  if (![top, chin, eyeLeft, eyeRight, cheekLeft, cheekRight].every(Boolean)) return null;

  const facialHeight = (chin.y - top.y) * height;
  if (!Number.isFinite(facialHeight) || facialHeight <= 0) return null;
  // Face landmarks do not include the top of the hair. Add a conservative
  // headroom estimate; the exported image must still be checked manually.
  const estimatedFullHeadHeight = facialHeight * 1.18;
  const estimatedSize = estimatedFullHeadHeight / 0.6;
  const maxSquare = Math.min(width, height);
  if (estimatedSize > maxSquare + 0.5 || estimatedSize < 600) return null;
  const size = Math.min(estimatedSize, maxSquare);

  const faceCenterX = ((cheekLeft.x + cheekRight.x) / 2) * width;
  const eyeY = ((eyeLeft.y + eyeRight.y) / 2) * height;
  const x = clamp(faceCenterX - size / 2, 0, width - size);
  const y = clamp(eyeY - size * 0.38, 0, height - size);
  return {
    x, y, size,
    targetHeadRatio: 0.6,
    targetEyeLineFromBottom: 0.62,
    hairlineEstimateApplied: true,
  };
}

/** Real-time camera hints only; the captured photo still needs a full review. */
export function getPhotoLiveGuidance({
  faceCount = 0,
  landmarks = null,
  blendshapes = [],
  frameAspectRatio = 1,
  brightness = null,
  backgroundMetrics = null,
} = {}) {
  if (faceCount === 0) return { status:'warning', message:'Расположите лицо внутри овала', detail:'Лицо пока не распознано. Смотрите прямо в камеру и обеспечьте хороший свет.' };
  if (faceCount > 1) return { status:'warning', message:'В кадре должен быть только один человек', detail:'Попросите остальных отойти и оставьте в кадре только заявителя.' };
  if (!Array.isArray(landmarks) || landmarks.length < 455) return { status:'waiting', message:'Настройте положение лица', detail:'Распознавание не получило достаточно ориентиров. Посмотрите прямо в камеру.' };

  const top=landmarks[10], chin=landmarks[152], left=landmarks[33], right=landmarks[263];
  const cheekLeft=landmarks[234], cheekRight=landmarks[454], nose=landmarks[1];
  if (![top,chin,left,right,cheekLeft,cheekRight,nose].every(Boolean)) return { status:'waiting', message:'Настройте положение лица', detail:'Не удалось определить ориентиры лица.' };

  const aspect=Number.isFinite(frameAspectRatio)&&frameAspectRatio>0?frameAspectRatio:1;
  const horizontalScale=Math.max(1,aspect);
  const verticalScale=Math.min(1,aspect);
  const headHeightPct=(chin.y-top.y)*verticalScale*100;
  const eyeMidY=(left.y+right.y)/2;
  const eyeHeightPct=(.5+(.5-eyeMidY)*verticalScale)*100;
  const faceWidth=Math.abs(cheekRight.x-cheekLeft.x);
  const centerX=(cheekLeft.x+cheekRight.x)/2;
  const centeringOffset=Math.abs(centerX-.5)*horizontalScale;
  const eyeMidX=(left.x+right.x)/2;
  const noseOffset=faceWidth>0?Math.abs(nose.x-eyeMidX)/faceWidth:1;
  const roll=Math.abs(Math.atan2((right.y-left.y)*verticalScale,(right.x-left.x)*horizontalScale)*180/Math.PI);

  if(headHeightPct<50) return {status:'warning',message:'Подойдите немного ближе',detail:'Лицо выглядит слишком маленьким в кадре. Оставьте свободное пространство вокруг головы.'};
  if(headHeightPct>69) return {status:'warning',message:'Немного отодвиньте камеру',detail:'Лицо занимает слишком много места. Оставьте запас над головой и по бокам.'};
  if(eyeHeightPct<56) return {status:'warning',message:'Поднимите голову немного выше',detail:'Глаза ниже целевой зоны. Ориентир — 56–69% от нижнего края.'};
  if(eyeHeightPct>69) return {status:'warning',message:'Опустите голову немного ниже',detail:'Глаза выше целевой зоны. Ориентир — 56–69% от нижнего края.'};
  if(centeringOffset>.045) return {status:'warning',message:'Расположите лицо по центру',detail:'Сместитесь так, чтобы центр лица совпал с центром кадра.'};
  if(noseOffset>.1||roll>4) return {status:'warning',message:'Поверните голову прямо',detail:'Смотрите в объектив без поворота и наклона головы.'};

  const shapes=blendshapeScores(blendshapes);
  const hasEyeSignal='eyeBlinkLeft' in shapes||'eyeBlinkRight' in shapes;
  const blink=Math.max(shapes.eyeBlinkLeft||0,shapes.eyeBlinkRight||0);
  if(hasEyeSignal&&blink>=.32) return {status:'warning',message:'Откройте оба глаза',detail:'Модель замечает возможный прищур или моргание. Посмотрите прямо в объектив и держите глаза открытыми.'};
  const hasExpressionSignal='mouthSmileLeft' in shapes||'mouthSmileRight' in shapes||'jawOpen' in shapes;
  const smile=Math.max(shapes.mouthSmileLeft||0,shapes.mouthSmileRight||0);
  const jawOpen=shapes.jawOpen||0;
  if(hasExpressionSignal&&(smile>=.34||jawOpen>=.3)) return {status:'warning',message:'Расслабьте выражение лица',detail:'Для DV требуется нейтральное выражение. Не улыбайтесь и держите рот закрытым.'};

  if(Number.isFinite(brightness)&&brightness<78) return {status:'warning',message:'Добавьте мягкого освещения',detail:'Кадр выглядит тёмным. Встаньте лицом к рассеянному источнику света.'};
  if(Number.isFinite(brightness)&&brightness>222) return {status:'warning',message:'Уменьшите яркий свет',detail:'Возможен пересвет. Избегайте прямого солнца и яркого окна за спиной.'};
  if(backgroundMetrics && Number.isFinite(backgroundMetrics.backgroundBrightness)) {
    if(backgroundMetrics.backgroundBrightness<190) return {status:'warning',message:'Нужен более светлый фон',detail:'Углы кадра выглядят слишком тёмными. Используйте ровный белый или почти белый фон.'};
    if(backgroundMetrics.backgroundSpread>42||backgroundMetrics.backgroundSaturation>48) return {status:'warning',message:'Выровняйте фон и освещение',detail:'В углах кадра заметны различия яркости или оттенка. Уберите предметы и тени на фоне.'};
  }

  return {status:'ready',message:'Положение хорошее — не двигайтесь',detail:'Геометрия лица, глаза, выражение и базовые условия света выглядят подходящими. Удерживайте положение для стабильного кадра.'};
}
