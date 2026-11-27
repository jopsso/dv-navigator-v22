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
export function analyzePhotoPixels(image) {
  if (typeof document === 'undefined' || !image) throw new Error('Для анализа изображения нужен браузер.');
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  if (!sourceWidth || !sourceHeight) throw new Error('Не удалось определить размеры изображения.');

  const scale = Math.min(1, 220 / Math.max(sourceWidth, sourceHeight));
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
  for (let offset = 0, index = 0; offset < data.length; offset += 4, index += 1) {
    const r = data[offset];
    const g = data[offset + 1];
    const b = data[offset + 2];
    const value = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    luma[index] = value;
    sum += value;
    sumSquares += value * value;
    if (value < 18) darkClipped += 1;
    if (value > 248) lightClipped += 1;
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

  const cornerWidth = Math.max(1, Math.floor(width * 0.14));
  const cornerHeight = Math.max(1, Math.floor(height * 0.14));
  const cornerLuma = [];
  const cornerSaturation = [];
  const corners = [
    [0, 0],
    [width - cornerWidth, 0],
    [0, height - cornerHeight],
    [width - cornerWidth, height - cornerHeight],
  ];
  for (const [startX, startY] of corners) {
    let localLuma = 0;
    let localSaturation = 0;
    let localCount = 0;
    for (let y = startY; y < startY + cornerHeight; y += 1) {
      for (let x = startX; x < startX + cornerWidth; x += 1) {
        const offset = (y * width + x) * 4;
        const r = data[offset];
        const g = data[offset + 1];
        const b = data[offset + 2];
        localLuma += 0.2126 * r + 0.7152 * g + 0.0722 * b;
        localSaturation += Math.max(r, g, b) - Math.min(r, g, b);
        localCount += 1;
      }
    }
    cornerLuma.push(localLuma / Math.max(1, localCount));
    cornerSaturation.push(localSaturation / Math.max(1, localCount));
  }

  return {
    brightness,
    contrast,
    sharpness,
    backgroundBrightness: cornerLuma.reduce((a, b) => a + b, 0) / cornerLuma.length,
    backgroundSpread: Math.max(...cornerLuma) - Math.min(...cornerLuma),
    backgroundSaturation: cornerSaturation.reduce((a, b) => a + b, 0) / cornerSaturation.length,
    clippedDarkRatio: darkClipped / count,
    clippedLightRatio: lightClipped / count,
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
    add('face-detection', 'Распознавание лица', 'unknown', 'AI-модель не загрузилась. Геометрию кадра нужно проверить вручную.');
  } else if (faceCount === 0) {
    add('face-detection', 'Распознавание лица', 'warning', 'Лицо не распознано. Попробуйте более чёткий снимок анфас.');
  } else if (faceCount > 1) {
    add('face-detection', 'В кадре только один заявитель', 'warning', 'Обнаружено несколько лиц. Для DV нужен отдельный снимок каждого заявителя.');
  } else if (!Array.isArray(landmarks) || landmarks.length < 264) {
    add('face-detection', 'Распознавание лица', 'unknown', 'Лицо найдено, но ориентиров для измерения композиции недостаточно.');
  } else {
    add('face-detection', 'В кадре обнаружено одно лицо', 'pass', 'Обнаружено одно лицо. Следующие измерения приблизительные.');

    const top = landmarks[10];
    const chin = landmarks[152];
    const eyeLeft = landmarks[33];
    const eyeRight = landmarks[263];
    const cheekLeft = landmarks[234];
    const cheekRight = landmarks[454];
    const nose = landmarks[1];

    if ([top, chin, eyeLeft, eyeRight, cheekLeft, cheekRight, nose].every(Boolean)) {
      const headHeightPct = (chin.y - top.y) * 100;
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
        'Высота головы — ориентир 50–69%',
        headHeightPct >= 50 && headHeightPct <= 69 ? 'pass' : 'warning',
        'Оценка по сетке лица: ' + headHeightPct.toFixed(1) + '%. Верх волос не определяется с абсолютной точностью — сверьте макушку вручную.'
      );
      add(
        'eye-line',
        'Уровень глаз — ориентир 56–69%',
        eyeHeightPct >= 56 && eyeHeightPct <= 69 ? 'pass' : 'warning',
        'Ориентировочно ' + eyeHeightPct.toFixed(1) + '% от нижнего края кадра.'
      );
      add(
        'centering',
        'Лицо расположено по центру',
        centeringOffset <= 0.055 ? 'pass' : 'warning',
        centeringOffset <= 0.055
          ? 'Горизонтальное положение лица близко к центру.'
          : 'Центр лица смещён примерно на ' + Math.round(centeringOffset * 100) + '% ширины кадра.'
      );
      add(
        'frontal',
        'Положение головы и наклон',
        noseOffset <= 0.12 && rollDegrees <= 5 ? 'pass' : 'warning',
        (noseOffset <= 0.12 ? 'Лицо близко к анфас' : 'Возможен поворот головы')
          + '; наклон линии глаз — ' + rollDegrees.toFixed(1) + '°.'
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
        hasEyeSignal ? (blink < 0.38 ? 'pass' : 'warning') : 'unknown',
        hasEyeSignal
          ? (blink < 0.38 ? 'Модель не обнаружила явного сигнала закрытых глаз.' : 'Возможен прищур или закрытые глаза — проверьте снимок.')
          : 'Модель не смогла надёжно оценить открытость глаз.'
      );
      add(
        'expression',
        'Нейтральное выражение лица',
        hasExpressionSignal ? (smile < 0.42 && jawOpen < 0.35 ? 'pass' : 'warning') : 'unknown',
        hasExpressionSignal
          ? (smile < 0.42 && jawOpen < 0.35 ? 'Нет выраженного сигнала улыбки или открытого рта.' : 'Возможно выражение не нейтральное — проверьте снимок.')
          : 'Выражение лица не удалось надёжно классифицировать.'
      );
    } else {
      add('composition', 'Измерение композиции', 'unknown', 'Не удалось получить все ориентиры лица.');
    }
  }

  if (pixelMetrics) {
    const backgroundOkay = pixelMetrics.backgroundBrightness >= 200
      && pixelMetrics.backgroundSpread <= 38
      && pixelMetrics.backgroundSaturation <= 48;
    add(
      'background',
      'Светлый и равномерный фон по углам',
      backgroundOkay ? 'pass' : 'warning',
      backgroundOkay
        ? 'Углы кадра выглядят светлыми и относительно равномерными. Это не заменяет проверку всего фона.'
        : 'По углам есть затемнение, оттенок или различия освещения. Проверьте фон целиком и тени вручную.'
    );
    add(
      'exposure',
      'Освещение и экспозиция',
      pixelMetrics.brightness >= 72 && pixelMetrics.brightness <= 224
        && pixelMetrics.clippedDarkRatio < 0.1 && pixelMetrics.clippedLightRatio < 0.1 ? 'pass' : 'warning',
      'Средняя яркость ' + Math.round(pixelMetrics.brightness) + '/255; оценка общая для всего кадра, а не только лица.'
    );
    add(
      'sharpness',
      'Резкость изображения',
      pixelMetrics.sharpness >= 18 ? 'pass' : 'warning',
      pixelMetrics.sharpness >= 18
        ? 'Алгоритм не обнаружил сильного размытия.'
        : 'Возможна недостаточная резкость. Проверьте глаза и контуры лица при увеличении.'
    );
    add(
      'contrast',
      'Контраст изображения',
      pixelMetrics.contrast >= 20 && pixelMetrics.contrast <= 100 ? 'pass' : 'warning',
      'Оценка контраста: ' + Math.round(pixelMetrics.contrast) + '/255.'
    );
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

  const headHeight = (chin.y - top.y) * height;
  if (!Number.isFinite(headHeight) || headHeight <= 0) return null;
  const estimatedSize = headHeight / 0.6;
  const maxSquare = Math.min(width, height);
  if (estimatedSize > maxSquare + 0.5 || estimatedSize < 600) return null;
  const size = Math.min(estimatedSize, maxSquare);

  const faceCenterX = ((cheekLeft.x + cheekRight.x) / 2) * width;
  const eyeY = ((eyeLeft.y + eyeRight.y) / 2) * height;
  const x = clamp(faceCenterX - size / 2, 0, width - size);
  const y = clamp(eyeY - size * 0.38, 0, height - size);
  return { x, y, size, targetHeadRatio: 0.6, targetEyeLineFromBottom: 0.62 };
}

/** Real-time camera hints only; the captured photo still needs a full review. */
export function getPhotoLiveGuidance({ faceCount=0, landmarks=null, frameAspectRatio=1, brightness=null }={}) {
  if (faceCount===0) return {status:'warning',message:'Расположите лицо внутри овала',detail:'Лицо пока не распознано. Смотрите прямо в камеру и обеспечьте хороший свет.'};
  if (faceCount>1) return {status:'warning',message:'В кадре должен быть только один человек',detail:'Попросите остальных отойти и оставьте в кадре только заявителя.'};
  if (!Array.isArray(landmarks)||landmarks.length<455) return {status:'waiting',message:'Настройте положение лица',detail:'Распознавание не получило достаточно ориентиров. Посмотрите прямо в камеру.'};
  const top=landmarks[10], chin=landmarks[152], left=landmarks[33], right=landmarks[263];
  const cheekLeft=landmarks[234], cheekRight=landmarks[454], nose=landmarks[1];
  if (![top,chin,left,right,cheekLeft,cheekRight,nose].every(Boolean)) return {status:'waiting',message:'Настройте положение лица',detail:'Не удалось определить ориентиры лица.'};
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
  if(headHeightPct<50) return {status:'warning',message:'Подойдите немного ближе',detail:'Лицо выглядит слишком маленьким. Ориентир высоты головы — 50–69% итогового квадрата.'};
  if(headHeightPct>69) return {status:'warning',message:'Немного отодвиньте камеру',detail:'Лицо занимает слишком много места. Оставьте небольшой запас вокруг головы.'};
  if(eyeHeightPct<56) return {status:'warning',message:'Поднимите голову немного выше',detail:'Глаза ниже целевой зоны. Ориентир — 56–69% от нижнего края.'};
  if(eyeHeightPct>69) return {status:'warning',message:'Опустите голову немного ниже',detail:'Глаза выше целевой зоны. Ориентир — 56–69% от нижнего края.'};
  if(centeringOffset>.055) return {status:'warning',message:'Расположите лицо по центру',detail:'Сместитесь так, чтобы центр лица совпал с центром овала.'};
  if(noseOffset>.12||roll>5) return {status:'warning',message:'Поверните голову прямо',detail:'Смотрите в объектив без поворота и наклона головы.'};
  if(Number.isFinite(brightness)&&brightness<65) return {status:'warning',message:'Добавьте мягкого освещения',detail:'Кадр выглядит тёмным. Встаньте лицом к источнику рассеянного света.'};
  if(Number.isFinite(brightness)&&brightness>232) return {status:'warning',message:'Уменьшите яркий свет сзади',detail:'Кадр может быть пересвечен. Избегайте окна или лампы за спиной.'};
  return {status:'ready',message:'Отлично! Удерживайте положение',detail:'Лицо по центру, угол близок к анфас. Сделайте снимок и проверьте полный отчёт ниже.'};
}
