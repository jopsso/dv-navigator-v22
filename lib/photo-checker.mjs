import { measurePhotoRegionSharpness } from './photo-quality-diagnostics.mjs';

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

const PHOTO_MANUAL_CHECK_COVERAGE = {
  'head-size': 'head-size',
  'eye-line': 'eye-line',
  frontal: 'front',
  eyes: 'expression',
  expression: 'expression',
  background: 'background',
  exposure: 'quality',
  sharpness: 'quality',
  'eye-sharpness': 'quality',
  contrast: 'quality',
  'face-light': 'quality',
  'eye-glare': 'glasses',
  accessories: 'glasses',
  'face-visibility': 'glasses',
};

const PHOTO_FORMAT_LABELS = {
  jpeg: 'JPEG',
  png: 'PNG',
  webp: 'WebP',
  gif: 'GIF',
  bmp: 'BMP',
  tiff: 'TIFF',
  avif: 'AVIF',
  heif: 'HEIC/HEIF',
  unknown: 'не определён',
};

export function detectPhotoFormat(headerBytes) {
  const bytes = headerBytes instanceof Uint8Array
    ? headerBytes
    : headerBytes instanceof ArrayBuffer
      ? new Uint8Array(headerBytes)
      : ArrayBuffer.isView(headerBytes)
        ? new Uint8Array(headerBytes.buffer, headerBytes.byteOffset, headerBytes.byteLength)
        : new Uint8Array();

  const ascii = (start, length) => String.fromCharCode(...bytes.slice(start, start + length));
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(1, 3) === 'PNG' && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'png';
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'webp';
  if (bytes.length >= 6 && ['GIF87a', 'GIF89a'].includes(ascii(0, 6))) return 'gif';
  if (bytes.length >= 2 && ascii(0, 2) === 'BM') return 'bmp';
  if (bytes.length >= 4 && ((ascii(0, 2) === 'II' && bytes[2] === 0x2a && bytes[3] === 0x00) || (ascii(0, 2) === 'MM' && bytes[2] === 0x00 && bytes[3] === 0x2a))) return 'tiff';
  if (bytes.length >= 12 && ascii(4, 4) === 'ftyp') {
    const brand = ascii(8, 4).toLowerCase();
    if (brand.startsWith('avif') || brand === 'avis') return 'avif';
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) return 'heif';
  }
  return 'unknown';
}

/** Inspect file bytes once; the filename and declared MIME type never override the signature. */
export function getPhotoFileAssessment({
  headerBytes = null,
  sizeBytes = 0,
  mimeType = '',
  fileName = '',
} = {}) {
  const format = detectPhotoFormat(headerBytes);
  const isJpeg = format === 'jpeg';
  const normalizedMime = String(mimeType || '').toLowerCase();
  const extensionLooksLikeImage = /\.(?:jpe?g|png|webp|gif|bmp|tiff?|avif|heic|heif)$/i.test(String(fileName || ''));
  const imageLike = format !== 'unknown' || normalizedMime.startsWith('image/') || extensionLooksLikeImage;
  const validSize = Number.isFinite(sizeBytes) && sizeBytes > 0;
  const tooLargeToDecode = validSize && sizeBytes > PHOTO_MAX_DECODE_BYTES;
  let issue = '';
  if (!validSize) issue = 'Файл пустой или имеет некорректный размер.';
  else if (tooLargeToDecode) issue = 'Исходный файл больше 25 MB. Браузерный анализ пропущен, чтобы не перегружать устройство.';
  else if (!imageLike) issue = 'Содержимое файла не распознано как изображение. Выберите фотографию в формате JPEG, PNG или другом поддерживаемом формате.';

  return {
    format,
    formatLabel: PHOTO_FORMAT_LABELS[format],
    isJpeg,
    imageLike,
    canDecode: !issue,
    tooLargeToDecode,
    issue,
    note: format === 'unknown'
      ? 'Формат не удалось определить по сигнатуре файла.'
      : isJpeg
        ? 'Файл распознан как JPEG по содержимому.'
        : 'Определён формат ' + PHOTO_FORMAT_LABELS[format] + '. Для итоговой DV-фотографии нужен JPEG; визуальная оценка может быть выполнена отдельно.',
  };
}

export function getPhotoResultStatus({
  technicalStatus = 'unknown',
  visualStatus = 'unknown',
  warningCount = 0,
  unknownCount = 0,
} = {}) {
  if (technicalStatus !== 'pass') return 'technical-warning';
  if (warningCount > 0 || visualStatus === 'warning') return 'warning';
  if (unknownCount > 0 || visualStatus === 'review' || visualStatus === 'unknown') return 'review';
  return 'pass';
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * Measure unusually bright, near-neutral patches around both eyes.
 * This is a glare warning signal only; it cannot identify eyeglasses.
 */
export function evaluatePhotoEyeGlare({
  pixelData = null,
  pixelWidth = 0,
  pixelHeight = 0,
  landmarks = null,
} = {}) {
  if (
    !ArrayBuffer.isView(pixelData)
    || !Number.isInteger(pixelWidth) || pixelWidth < 2
    || !Number.isInteger(pixelHeight) || pixelHeight < 2
    || pixelData.length < pixelWidth * pixelHeight * 4
    || !Array.isArray(landmarks) || landmarks.length < 455
  ) {
    return { available: false, reason: 'eye-region-unavailable' };
  }

  const eyeRegions = [
    { name: 'left', outer: 33, inner: 133, upper: 159, lower: 145 },
    { name: 'right', outer: 263, inner: 362, upper: 386, lower: 374 },
  ];
  let sampleCount = 0;
  let brightNeutralCount = 0;
  let largestHighlightCluster = 0;
  const eyeResults = [];

  for (const eye of eyeRegions) {
    const points = [landmarks[eye.outer], landmarks[eye.inner], landmarks[eye.upper], landmarks[eye.lower]];
    if (!points.every(point => point && Number.isFinite(point.x) && Number.isFinite(point.y))) {
      eyeResults.push({ name: eye.name, available: false });
      continue;
    }

    const eyeWidth = Math.abs(points[0].x - points[1].x);
    if (eyeWidth < 0.008) {
      eyeResults.push({ name: eye.name, available: false });
      continue;
    }

    const minX = Math.min(points[0].x, points[1].x);
    const maxX = Math.max(points[0].x, points[1].x);
    const eyeCenterY = (points[2].y + points[3].y) / 2;
    const eyeHeight = Math.max(Math.abs(points[3].y - points[2].y), eyeWidth * 0.16);
    const padX = eyeWidth * 0.52;
    const padY = Math.max(eyeHeight * 0.8, eyeWidth * 0.24);
    const x0 = clamp(Math.floor((minX - padX) * pixelWidth), 0, pixelWidth - 1);
    const x1 = clamp(Math.ceil((maxX + padX) * pixelWidth), x0 + 1, pixelWidth);
    const y0 = clamp(Math.floor((eyeCenterY - eyeHeight / 2 - padY) * pixelHeight), 0, pixelHeight - 1);
    const y1 = clamp(Math.ceil((eyeCenterY + eyeHeight / 2 + padY) * pixelHeight), y0 + 1, pixelHeight);
    const roiWidth = x1 - x0;
    const roiHeight = y1 - y0;
    const bright = new Uint8Array(roiWidth * roiHeight);
    let eyeSamples = 0;
    let eyeBright = 0;

    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const source = (y * pixelWidth + x) * 4;
        const red = pixelData[source];
        const green = pixelData[source + 1];
        const blue = pixelData[source + 2];
        const luma = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
        const saturation = Math.max(red, green, blue) - Math.min(red, green, blue);
        const isBrightNeutral = luma >= 248 && saturation <= 30;
        const local = (y - y0) * roiWidth + (x - x0);
        bright[local] = isBrightNeutral ? 1 : 0;
        eyeSamples += 1;
        if (isBrightNeutral) eyeBright += 1;
      }
    }

    // Largest 8-connected highlight patch helps avoid reacting to isolated pixels.
    const visited = new Uint8Array(bright.length);
    let eyeLargestCluster = 0;
    const queue = new Int32Array(bright.length);
    for (let start = 0; start < bright.length; start += 1) {
      if (!bright[start] || visited[start]) continue;
      let head = 0;
      let tail = 0;
      let clusterSize = 0;
      queue[tail++] = start;
      visited[start] = 1;
      while (head < tail) {
        const current = queue[head++];
        clusterSize += 1;
        const cx = current % roiWidth;
        const cy = Math.floor(current / roiWidth);
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || nx >= roiWidth || ny < 0 || ny >= roiHeight) continue;
            const next = ny * roiWidth + nx;
            if (bright[next] && !visited[next]) {
              visited[next] = 1;
              queue[tail++] = next;
            }
          }
        }
      }
      eyeLargestCluster = Math.max(eyeLargestCluster, clusterSize);
    }

    sampleCount += eyeSamples;
    brightNeutralCount += eyeBright;
    largestHighlightCluster = Math.max(largestHighlightCluster, eyeLargestCluster);
    eyeResults.push({
      name: eye.name,
      available: true,
      sampleCount: eyeSamples,
      brightNeutralRatio: eyeSamples ? eyeBright / eyeSamples : 0,
      largestHighlightCluster: eyeLargestCluster,
    });
  }

  if (eyeResults.filter(item => item.available).length !== 2 || sampleCount < 40) {
    return { available: false, reason: 'insufficient-eye-regions', eyes: eyeResults };
  }

  return {
    available: true,
    sampleCount,
    brightNeutralRatio: brightNeutralCount / sampleCount,
    largestHighlightCluster,
    eyes: eyeResults,
  };
}

/** Check file-level requirements for a Diversity Visa entry image. */
export function evaluatePhotoMetadata({ jpegSignature, sizeBytes, width, height, readable }) {
  const compressionRatio = Number.isFinite(sizeBytes) && sizeBytes > 0
    && Number.isFinite(width) && width > 0
    && Number.isFinite(height) && height > 0
    ? (width * height * 3) / sizeBytes
    : null;
  const checks = [
    {
      id: 'format',
      label: 'Формат JPEG (.jpg)',
      passed: Boolean(jpegSignature),
      detail: jpegSignature ? 'Содержимое файла распознано как JPEG.' : 'Нужен настоящий JPEG-файл. Одного расширения .jpg или .jpeg недостаточно.',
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
    {
      id: 'compression',
      label: 'Сжатие JPEG не выше 20:1',
      passed: Boolean(jpegSignature) && Number.isFinite(compressionRatio) && compressionRatio <= 20,
      detail: compressionRatio === null
        ? 'Не удалось рассчитать коэффициент сжатия: нужны читаемые размеры изображения и корректный размер файла.'
        : 'Оценочный коэффициент 24-bit RGB: ' + compressionRatio.toFixed(1) + ':1. Допускается не более 20:1.',
    },
  ];
  const passedCount = checks.filter((item) => item.passed).length;
  return { checks, passedCount, compressionRatio, technicalStatus: passedCount === checks.length ? 'pass' : 'fail' };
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
    let localSaturation = 0;
    let localDark = 0;
    let localCount = 0;
    for (let y = startY; y < startY + cornerSizeY; y += 1) {
      for (let x = startX; x < startX + cornerSizeX; x += 1) {
        const index = y * width + x;
        const offset = index * 4;
        const red = data[offset];
        const green = data[offset + 1];
        const blue = data[offset + 2];
        localSum += luma[index];
        localSaturation += Math.max(red, green, blue) - Math.min(red, green, blue);
        if (luma[index] < 150) localDark += 1;
        localCount += 1;
      }
    }
    cornerStats.push({
      brightness: localSum / Math.max(1, localCount),
      saturation: localSaturation / Math.max(1, localCount),
      darkRatio: localDark / Math.max(1, localCount),
    });
  }
  const cornerBrightnesses = cornerStats.map(item => item.brightness);
  const cleanCorners = cornerStats.filter(item => item.brightness >= 185
    && item.saturation <= 48 && item.darkRatio <= 0.15).length;
  const clearlyBadCorners = cornerStats.filter(item => item.brightness < 165
    || item.saturation > 58 || item.darkRatio > 0.28).length;
  const backgroundCornerMetrics = {
    sampleCount: corners.length,
    cleanCount: cleanCorners,
    clearlyBadCount: clearlyBadCorners,
    meanBrightness: cornerBrightnesses.reduce((sum, value) => sum + value, 0) / Math.max(1, cornerBrightnesses.length),
    spread: cornerBrightnesses.length ? Math.max(...cornerBrightnesses) - Math.min(...cornerBrightnesses) : null,
  };

  let faceBrightness = null;
  let faceLightDifference = null;
  let faceClippedDarkRatio = null;
  let faceClippedLightRatio = null;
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
      let faceSampleCount = 0, faceDarkClipped = 0, faceLightClipped = 0;
      for (let y = startY; y < endY; y += 1) {
        for (let x = startX; x < endX; x += 1) {
          const value = luma[y * width + x];
          if (value < 18) faceDarkClipped += 1;
          if (value > 248) faceLightClipped += 1;
          faceSampleCount += 1;
          if (x / width < midX) { leftSum += value; leftCount += 1; }
          else { rightSum += value; rightCount += 1; }
        }
      }
      if (leftCount && rightCount && faceSampleCount) {
        const leftMean = leftSum / leftCount;
        const rightMean = rightSum / rightCount;
        faceBrightness = (leftMean + rightMean) / 2;
        faceLightDifference = Math.abs(leftMean - rightMean);
        faceClippedDarkRatio = faceDarkClipped / faceSampleCount;
        faceClippedLightRatio = faceLightClipped / faceSampleCount;
      }
    }
  }

  const regionSharpness = measurePhotoRegionSharpness({ luma, width, height, landmarks });

  return {
    brightness,
    contrast,
    sharpness,
    regionSharpness,
    backgroundBrightness: brightness,
    backgroundSpread: Math.max(...cornerBrightnesses) - Math.min(...cornerBrightnesses),
    backgroundCornerMetrics,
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
    faceClippedDarkRatio,
    faceClippedLightRatio,
    eyeGlare: evaluatePhotoEyeGlare({
      pixelData: data,
      pixelWidth: width,
      pixelHeight: height,
      landmarks,
    }),
  };
}

function blendshapeScores(blendshapes) {
  const categories = Array.isArray(blendshapes)
    ? blendshapes
    : Array.isArray(blendshapes?.categories) ? blendshapes.categories : [];
  return Object.fromEntries(categories.map((item) => [item.categoryName, Number(item.score) || 0]));
}

/** Build cautious computer-vision signals from face landmarks and pixel metrics. */
export function evaluatePhotoLandmarkQuality(landmarks) {
  const requiredIndexes = [10, 152, 33, 263, 234, 454, 1];
  if (!Array.isArray(landmarks) || landmarks.length <= Math.max(...requiredIndexes)) {
    return {
      level: 'unknown',
      label: 'Недостаточно данных',
      detail: 'Не все ключевые точки лица доступны. Не используйте автоматическое позиционирование без ручной сверки.',
    };
  }

  const points = requiredIndexes.map(index => landmarks[index]);
  const coordinatesAvailable = points.every(point => point
    && Number.isFinite(point.x)
    && Number.isFinite(point.y));
  if (!coordinatesAvailable) {
    return {
      level: 'unknown',
      label: 'Недостаточно данных',
      detail: 'Часть координат лица отсутствует. Проверьте положение глаз, макушки и подбородка вручную.',
    };
  }

  const pointsInsideImage = points.every(point =>
    point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1
  );
  const [top, chin, eyeLeft, eyeRight, cheekLeft, cheekRight, nose] = points;
  const faceHeight = chin.y - top.y;
  const faceWidth = Math.abs(cheekRight.x - cheekLeft.x);
  const eyeSpan = Math.hypot(eyeRight.x - eyeLeft.x, eyeRight.y - eyeLeft.y);
  const eyeMidY = (eyeLeft.y + eyeRight.y) / 2;
  const noseBetweenEyesAndChin = nose.y > eyeMidY && nose.y < chin.y;
  const proportionsPlausible = faceHeight >= 0.12
    && faceHeight <= 0.95
    && faceWidth >= 0.07
    && faceWidth <= 0.9
    && eyeSpan >= faceWidth * 0.2
    && eyeSpan <= faceWidth * 0.9
    && top.y < eyeMidY
    && noseBetweenEyesAndChin;

  if (!pointsInsideImage || !proportionsPlausible) {
    return {
      level: 'review',
      label: 'Требуется ручная сверка',
      detail: 'Часть ориентиров выходит за границы кадра или их взаимное расположение нетипично. Это не оценка вероятности модели: проверьте точки вручную.',
    };
  }

  return {
    level: 'high',
    label: 'Хорошее качество ориентиров',
    detail: 'Ключевые точки находятся в кадре и имеют правдоподобное взаимное расположение. Это геометрическая проверка, а не вероятность правильного распознавания.',
  };
}

export function evaluatePhotoVisual({
  faceDetectionAvailable = false,
  faceCount = 0,
  landmarks = null,
  blendshapes = [],
  pixelMetrics = null,
  segmentation = null,
  facePose = null,
  accessoryAnalysis = null,
} = {}) {
  const checks = [];
  const measurements = { headHeightPct: null, eyeLinePct: null, eyeLineFromTopPct: null, faceCenterXPct: null, eyeTiltDegrees: null, landmarkQuality: null, facePose: null, qualitySignals: null, accessorySignals: null };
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
      const signedEyeTiltDegrees = Math.atan2(eyeRight.y - eyeLeft.y, eyeRight.x - eyeLeft.x) * 180 / Math.PI;
      const rollDegrees = Math.abs(signedEyeTiltDegrees);
      const landmarkQuality = evaluatePhotoLandmarkQuality(landmarks);
      const landmarkGeometryReliable = landmarkQuality.level === 'high';
      measurements.eyeLinePct = eyeHeightPct;
      measurements.eyeLineFromTopPct = eyeY * 100;
      measurements.eyeLineRangeFromTopPct = { min: 31, max: 44 };
      measurements.faceCenterXPct = faceCenterX * 100;
      measurements.eyeTiltDegrees = signedEyeTiltDegrees;
      measurements.centerOffsetPct = centeringOffset * 100;
      measurements.landmarkQuality = landmarkQuality;
      add(
        'landmark-quality',
        'Качество геометрических ориентиров',
        landmarkGeometryReliable ? 'pass' : 'unknown',
        landmarkQuality.detail
      );

      const hasHeadTop = segmentation?.available
        && (segmentation.headTopDetected ?? segmentation.hairDetected)
        && Number.isFinite(segmentation.headHeightPct);
      const measuredHeadHeight = hasHeadTop ? segmentation.headHeightPct : null;
      const estimatedFromPersonMask = segmentation?.headTopSource === 'person-silhouette';
      measurements.headHeightPct = measuredHeadHeight;
      add(
        'head-size',
        'Полная высота головы с волосами — 50–69%',
        measuredHeadHeight === null || estimatedFromPersonMask
          ? 'unknown'
          : measuredHeadHeight >= 50 && measuredHeadHeight <= 69 ? 'pass' : 'warning',
        measuredHeadHeight === null
          ? 'Верх головы не удалось надёжно выделить даже по силуэту человека. Измерьте от самой верхней точки волос до подбородка вручную.'
          : estimatedFromPersonMask
            ? 'Верх головы приблизительно найден по силуэту человека (' + measuredHeadHeight.toFixed(1) + '%). Маска волос не смогла уверенно выделить отдельные пряди; проверьте макушку вручную, особенно если есть головной убор.'
            : 'По маске волос высота головы от верхней точки волос до подбородка составляет примерно ' + measuredHeadHeight.toFixed(1) + '%. Ориентир Госдепартамента — 50–69%; проверьте контур вручную по официальному шаблону.'
      );
      add(
        'eye-line',
        'Уровень глаз — ориентир 56–69%',
        !landmarkGeometryReliable
          ? 'unknown'
          : eyeHeightPct >= 56 && eyeHeightPct <= 69 ? 'pass' : 'warning',
        !landmarkGeometryReliable
          ? 'Положение глаз видно на изображении, но качество геометрических ориентиров недостаточно для автоматического вывода. Проверьте линию вручную.'
          : 'Ориентировочно ' + eyeHeightPct.toFixed(1) + '% от нижнего края кадра; официальный диапазон — 56–69%.'
      );
      add(
        'centering',
        'Лицо расположено по центру',
        !landmarkGeometryReliable
          ? 'unknown'
          : centeringOffset <= 0.045 ? 'pass' : 'warning',
        !landmarkGeometryReliable
          ? 'Центрирование не подтверждено: требуется ручная сверка положения лица.'
          : centeringOffset <= 0.045
            ? 'Горизонтальное положение лица близко к центру.'
            : 'Центр лица смещён примерно на ' + Math.round(centeringOffset * 100) + '% ширины кадра. Выровняйте лицо по центру.'
      );
      const poseAvailable = facePose?.available === true
        && [facePose.yawDegrees, facePose.pitchDegrees, facePose.rollDegrees].every(Number.isFinite);
      if (poseAvailable) {
        const yaw = Math.abs(facePose.yawDegrees);
        const pitch = Math.abs(facePose.pitchDegrees);
        const roll = Math.abs(facePose.rollDegrees);
        const poseOkay = yaw <= 10 && pitch <= 10 && roll <= 5;
        add(
          'frontal',
          'Положение головы — 3D-анализ',
          poseOkay ? 'pass' : 'warning',
          'Оценка 3D-позы MediaPipe: поворот ' + yaw.toFixed(1) + '°, наклон вверх/вниз '
            + pitch.toFixed(1) + '°, наклон в сторону ' + roll.toFixed(1) + '°. '
            + (poseOkay
              ? 'Положение близко к анфас. Угловые пороги — ориентир анализатора, а не отдельная числовая норма Госдепартамента.'
              : 'Голова заметно отклонена от прямого положения. Посмотрите прямо в объектив и держите голову ровно.')
        );
        measurements.facePose = {
          yawDegrees: facePose.yawDegrees,
          pitchDegrees: facePose.pitchDegrees,
          rollDegrees: facePose.rollDegrees,
        };
      } else {
        add(
          'frontal',
          'Положение головы — 3D-анализ',
          'unknown',
          '3D-матрица положения лица недоступна. Двумерные ориентиры не позволяют надёжно подтвердить поворот и наклон головы; проверьте снимок по официальному шаблону.'
        );
      }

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

      const eyeGlare = pixelMetrics?.eyeGlare;
      const possibleEyeGlare = eyeGlare?.available
        && eyeGlare.brightNeutralRatio >= 0.1
        && eyeGlare.largestHighlightCluster >= 5;
      add(
        'eye-glare',
        'Блики и отражения в области глаз',
        possibleEyeGlare ? 'warning' : 'unknown',
        possibleEyeGlare
          ? 'В области глаз найдено крупное яркое нейтральное отражение (' + Math.round(eyeGlare.brightNeutralRatio * 100)
            + '% выборки). Это может быть блик на линзах или другой источник отражения. Проверьте исходник крупным планом; для DV очки обычно не допускаются.'
          : eyeGlare?.available
            ? 'Крупный яркий блик автоматически не выделен, но это не подтверждает отсутствие очков или слабых отражений. Убедитесь, что глаза ничем не закрыты и на снимке нет очков.'
            : 'Область глаз не удалось отдельно проверить на блики. Проверьте отражения и видимость обоих глаз вручную.'
      );
    } else {
      add('composition', 'Измерение композиции', 'unknown', 'Не удалось получить все ориентиры лица.');
    }
  }

  if (pixelMetrics) {
    const regionalSharpness = pixelMetrics.regionSharpness;
    measurements.qualitySignals = {
      globalSharpness: Number.isFinite(pixelMetrics.sharpness) ? pixelMetrics.sharpness : null,
      faceSharpness: regionalSharpness?.face?.available ? regionalSharpness.face.value : null,
      leftEyeSharpness: regionalSharpness?.leftEye?.available ? regionalSharpness.leftEye.value : null,
      rightEyeSharpness: regionalSharpness?.rightEye?.available ? regionalSharpness.rightEye.value : null,
      meanEyeSharpness: Number.isFinite(regionalSharpness?.meanEyeSharpness) ? regionalSharpness.meanEyeSharpness : null,
      backgroundRegionalSpread: Number.isFinite(segmentation?.backgroundMetrics?.regionalBrightnessSpread) ? segmentation.backgroundMetrics.regionalBrightnessSpread : null,
      calibrated: false,
    };
    const segmentedBackground = segmentation?.available ? segmentation.backgroundMetrics : null;
    if (segmentedBackground && segmentedBackground.sampleCount >= 120) {
      // Official plain white/off-white samples cluster well below these limits.
      // The tighter spread/saturation bounds distinguish a clean backdrop from
      // bright but textured/colored surfaces such as brick or blue walls.
      const backgroundOkay = segmentedBackground.brightness >= 195
        && segmentedBackground.spread <= 28
        && segmentedBackground.saturation <= 10
        && segmentedBackground.darkRatio <= 0.1;
      // Do not turn every small threshold deviation into a rejection. The
      // State Department accepts both white and off-white backgrounds and does
      // not publish a numeric luminance cutoff. Clear failures remain warnings;
      // borderline light/neutral samples stay unknown for explicit manual review.
      const backgroundClearlyBad = segmentedBackground.brightness < 165
        || segmentedBackground.spread > 30
        || segmentedBackground.saturation > 20
        || segmentedBackground.darkRatio > 0.28;
      const backgroundStatus = backgroundOkay ? 'pass' : backgroundClearlyBad ? 'warning' : 'unknown';
      add(
        'background',
        'Светлый и равномерный фон',
        backgroundStatus,
        'Модель отделила фон от человека и оценила ' + Math.round(segmentedBackground.coverage * 100)
          + '% площади кадра: средняя яркость ' + Math.round(segmentedBackground.brightness) + '/255, разброс яркости '
          + Math.round(segmentedBackground.spread) + ', тёмные пиксели ' + Math.round(segmentedBackground.darkRatio * 100)
          + '%. ' + (Number.isFinite(segmentedBackground.regionalBrightnessSpread)
            ? 'Пространственный перепад яркости фона — ' + Math.round(segmentedBackground.regionalBrightnessSpread) + '/255. '
            : '') + (backgroundStatus === 'pass'
            ? 'Маска фона выглядит светлой и относительно ровной; проверьте отсутствие видимых теней.'
            : backgroundStatus === 'warning'
              ? 'Обнаружены выраженные признаки тёмного, цветного, затенённого или текстурного фона. Проверьте исходник и при необходимости переснимите.'
              : 'Показатели находятся в пограничной зоне. Светлый или почти белый фон нельзя надёжно отклонить только по этим числам; сверьте его визуально по официальным примерам. Это не автоматический отказ.')
      );
    } else if (segmentation?.available) {
      add(
        'background',
        'Светлый и равномерный фон',
        'unknown',
        'Модель не выделила достаточно пикселей фона для надёжной оценки. Проверьте фон и тени вручную.'
      );
    } else {
      const corners = pixelMetrics.backgroundCornerMetrics;
      const legacyBrightness = Number.isFinite(pixelMetrics.edgeBackgroundBrightness)
        ? pixelMetrics.edgeBackgroundBrightness
        : pixelMetrics.backgroundBrightness;
      const legacySpread = Number.isFinite(pixelMetrics.edgeBackgroundSpread)
        ? pixelMetrics.edgeBackgroundSpread
        : pixelMetrics.backgroundSpread;
      const legacyEdgeOkay = Number.isFinite(legacyBrightness) && legacyBrightness >= 205
        && Number.isFinite(legacySpread) && legacySpread <= 34
        && Number(pixelMetrics.backgroundSaturation) <= 42
        && (!Number.isFinite(pixelMetrics.edgeBackgroundDarkRatio) || pixelMetrics.edgeBackgroundDarkRatio <= 0.12);
      const legacyEdgeClearlyBad = (Number.isFinite(legacyBrightness) && legacyBrightness < 165)
        || (Number.isFinite(legacySpread) && legacySpread > 50)
        || Number(pixelMetrics.backgroundSaturation) > 58
        || (Number.isFinite(pixelMetrics.edgeBackgroundDarkRatio) && pixelMetrics.edgeBackgroundDarkRatio > 0.28);
      const backgroundStatus = corners
        ? corners.cleanCount >= 3
          ? 'pass'
          : corners.clearlyBadCount >= 3
            ? 'warning'
            : 'unknown'
        : legacyEdgeOkay ? 'pass' : legacyEdgeClearlyBad ? 'warning' : 'unknown';
      add(
        'background',
        'Светлый и относительно равномерный фон',
        backgroundStatus,
        backgroundStatus === 'pass'
          ? corners
            ? 'Не менее трёх углов кадра выглядят светлыми и нейтральными. Краевые участки с волосами и одеждой не принимаются за фон; проверьте отсутствие заметных теней вручную.'
            : 'Краевые зоны выглядят светлыми и равномерными. Это резервная эвристика без сегментации; проверьте отсутствие заметных теней вручную.'
          : backgroundStatus === 'warning'
            ? 'Большинство углов кадра выглядят тёмными, цветными или сильно затенёнными. Проверьте фон и равномерность освещения.'
            : 'Без надёжных угловых образцов нельзя отделить фон от волос и одежды по краям кадра. Проверьте однотонный белый или почти белый фон вручную; это не автоматический отказ.'
      );
    }
    const faceExposureAvailable = Number.isFinite(pixelMetrics.faceClippedDarkRatio)
      && Number.isFinite(pixelMetrics.faceClippedLightRatio);
    const faceExposureOkay = faceExposureAvailable
      && pixelMetrics.faceClippedDarkRatio <= 0.08
      && pixelMetrics.faceClippedLightRatio <= 0.08;
    add(
      'exposure',
      'Освещение и экспозиция лица',
      !faceExposureAvailable ? 'unknown' : faceExposureOkay ? 'pass' : 'warning',
      faceExposureAvailable
        ? 'Проверена потеря деталей в тенях и светах только внутри области лица. Тёмные волосы и одежда не влияют на этот показатель; оттенок кожи не используется как порог допуска.'
        : 'Не удалось надёжно выделить область лица для проверки пересвета и потери деталей. Оцените освещение лица вручную.'
    );
    add(
      'sharpness',
      'Резкость изображения',
      pixelMetrics.sharpness >= 22 ? 'pass' : 'warning',
      pixelMetrics.sharpness >= 22
        ? 'Алгоритм не обнаружил сильного размытия. Дополнительно проверьте резкость глаз при увеличении.'
        : 'Возможна недостаточная резкость или смаз. Проверьте глаза и контуры лица при увеличении.'
    );
    if (regionalSharpness?.available) {
      add(
        'eye-sharpness',
        'Резкость области глаз — дополнительная диагностика',
        'unknown',
        'Локальный показатель резкости: ' + (Number.isFinite(regionalSharpness.meanEyeSharpness) ? regionalSharpness.meanEyeSharpness.toFixed(1) : 'не рассчитан')
          + ' (левый глаз: ' + (regionalSharpness.leftEye?.available ? regionalSharpness.leftEye.value.toFixed(1) : 'н/д')
          + ', правый глаз: ' + (regionalSharpness.rightEye?.available ? regionalSharpness.rightEye.value.toFixed(1) : 'н/д')
          + '). Это новый диагностический сигнал без калиброванного порога допуска; он не заменяет осмотр глаз при увеличении.'
      );
    }
    add(
      'contrast',
      'Контраст изображения',
      pixelMetrics.contrast >= 18 && pixelMetrics.contrast <= 104 ? 'pass' : 'warning',
      'Оценка контраста: ' + Math.round(pixelMetrics.contrast) + '/255.'
    );
    if (Number.isFinite(pixelMetrics.faceBrightness) && Number.isFinite(pixelMetrics.faceLightDifference)) {
      // Average face luminance varies naturally with skin tone and must not be
      // treated as an exposure threshold. Assess directional lighting only.
      const faceLightOkay = pixelMetrics.faceLightDifference <= 42;
      add(
        'face-light',
        'Равномерное освещение лица',
        faceLightOkay ? 'pass' : 'warning',
        'Разница яркости между левой и правой сторонами лица — '
          + Math.round(pixelMetrics.faceLightDifference) + '/255. Этот показатель оценивает неравномерность света, а не оттенок кожи. Проверьте отсутствие резких теней.'
      );
    }
  } else {
    add('background', 'Светлый и равномерный фон', 'unknown', 'Фон не удалось автоматически оценить. Проверьте его вручную на исходной фотографии.');
    add('exposure', 'Освещение и экспозиция', 'unknown', 'Автоматическая оценка освещения недоступна. Убедитесь, что лицо не затемнено и не пересвечено.');
    add('sharpness', 'Резкость изображения', 'unknown', 'Автоматическая оценка резкости недоступна. Увеличьте область глаз и проверьте отсутствие смаза.');
    add('contrast', 'Контраст изображения', 'unknown', 'Автоматическая оценка контраста недоступна. Убедитесь, что черты лица отчётливо видны.');
    add('face-light', 'Равномерное освещение лица', 'unknown', 'Не удалось измерить распределение света по лицу. Проверьте отсутствие резких теней вручную.');
  }

  const accessoryAttributes = accessoryAnalysis?.available ? accessoryAnalysis.attributes : null;
  const accessoryNames = [
    ['left_eye_open', 'открытый левый глаз'],
    ['right_eye_open', 'открытый правый глаз'],
    ['eyeglasses', 'обычные очки'],
    ['mask', 'маска'],
    ['sunglasses', 'солнцезащитные очки'],
  ];
  const validAccessoryScores = accessoryAttributes
    && accessoryNames.every(([key]) => Number.isFinite(accessoryAttributes[key])
      && accessoryAttributes[key] >= 0 && accessoryAttributes[key] <= 1);
  measurements.accessorySignals = validAccessoryScores
    ? Object.fromEntries(accessoryNames.map(([key]) => [key, accessoryAttributes[key]]))
    : null;
  if (!checks.some(item => item.id === 'accessories')) {
    const accessoryDetail = validAccessoryScores
      ? 'Экспериментальная локальная модель FaceAttribNet показала сигналы: '
        + accessoryNames.map(([key, label]) => label + ' — ' + Math.round(accessoryAttributes[key] * 100) + '%').join('; ')
        + (Number.isFinite(accessoryAnalysis.inferenceMs) ? '. Время модели: ' + accessoryAnalysis.inferenceMs.toFixed(1) + ' мс.' : '.')
        + ' Это независимые, пока не калиброванные на DV-фотографиях оценки, а не подтверждённые вероятности. Автоматический вывод не делается: проверьте отсутствие очков и предметов, закрывающих лицо, вручную.'
      : 'Автомодель не умеет надёжно подтверждать отсутствие аксессуаров.'
        + (accessoryAnalysis?.reason && accessoryAnalysis.reason !== 'feature-disabled'
          ? ' Экспериментальная проверка недоступна: ' + String(accessoryAnalysis.reason).slice(0, 120) + '.'
          : '')
        + ' Для DV снимите очки, солнцезащитные/тонированные очки и наушники/беспроводную гарнитуру. Слуховой аппарат, который вы обычно носите, допускается. Головной убор допустим только в религиозном исключении при ежедневном ношении; лицо должно быть полностью видно, без теней.';
    add(
      'accessories',
      'Очки, наушники и головные уборы',
      'unknown',
      accessoryDetail
    );
  }
  if (!checks.some(item => item.id === 'face-visibility')) {
    add(
      'face-visibility',
      'Лицо полностью открыто',
      'unknown',
      'Наличие лицевых ориентиров не доказывает, что лицо ничем не закрыто. Вручную проверьте, что видны лоб, оба глаза, нос, рот и подбородок; нет маски, руки, шарфа или волос, закрывающих лицо.'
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
    measurements,
    facePose: facePose?.available ? facePose : null,
    segmentation: segmentation?.available ? {
      available: true,
      hairDetected: Boolean(segmentation.hairDetected),
      headTopDetected: Boolean(segmentation.headTopDetected ?? segmentation.hairDetected),
      headTopSource: segmentation.headTopSource || (segmentation.hairDetected ? 'hair-mask' : null),
      hairTopY: Number.isFinite(segmentation.headTopY) ? segmentation.headTopY
        : Number.isFinite(segmentation.hairTopY) ? segmentation.hairTopY : null,
      headHeightPct: Number.isFinite(segmentation.headHeightPct) ? segmentation.headHeightPct : null,
      hairBandLeft: Number.isFinite(segmentation.hairBandLeft) ? segmentation.hairBandLeft : null,
      hairBandRight: Number.isFinite(segmentation.hairBandRight) ? segmentation.hairBandRight : null,
      backgroundMetrics: segmentation.backgroundMetrics || null,
    } : null,
  };
}


const PHOTO_CRITICAL_CHECKS = new Set([
  'face-detection',
  'head-size',
  'frontal',
  'eyes',
  'expression',
  'eye-glare',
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
  'eye-sharpness': 'Увеличьте оба глаза и проверьте, что контуры век и радужки выглядят чётко. Новый числовой показатель пока используется только как дополнительная диагностика.',
  'contrast': 'Избегайте жёсткого света и сильной обработки; проверьте, что черты лица отчётливо видны.',
  'face-light': 'Повернитесь к мягкому источнику света, чтобы обе стороны лица были освещены примерно одинаково.',
  'eye-glare': 'Проверьте снимок в увеличении. Уберите очки и устраните любые отражения, закрывающие глаза; если блик остаётся, переснимите фото при мягком рассеянном свете.',
  'accessories': 'Снимите очки, солнцезащитные/тонированные очки и наушники/беспроводную гарнитуру. Обычно используемый слуховой аппарат допускается. Религиозный головной убор возможен только при ежедневном ношении; лицо должно быть полностью видно и без теней.',
  'face-visibility': 'Уберите маску, шарф, руку или волосы с лица. На снимке должны быть полностью видны лоб, оба глаза, нос, рот и подбородок.',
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
      summary: 'Автоматическая проверка обнаружила одно или несколько замечаний. Сверьте конкретные пункты ниже; неопределённые параметры отдельно отмечены как требующие ручной проверки.',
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
      const rank = (item) => {
        if (item.status === 'warning') return PHOTO_CRITICAL_CHECKS.has(item.id) ? 0 : 1;
        if (item.id === 'face-visibility') return 2;
        if (item.id === 'accessories') return 3;
        if (item.id === 'head-size') return 4;
        if (item.id === 'eye-glare') return 5;
        return 6;
      };
      return rank(left) - rank(right);
    });

  const actions = orderedItems.map((item) => ({
    id: item.id,
    label: item.label || 'Дополнительная проверка',
    status: item.status,
    instruction: item.id === 'background' && item.status === 'unknown'
      ? 'Сверьте фон визуально: он должен быть белым или почти белым, однотонным, без заметных теней, текстуры, линий и предметов. Если он выглядит соответствующим требованиям, не переснимайте фото только из-за пограничного числового показателя.'
      : item.status === 'unknown' && item.id === 'accessories'
        ? 'Автоматическая модель не смогла надёжно определить наличие аксессуаров. Проверьте вручную: нет ли очков, солнцезащитных очков или наушников. Обычно используемый слуховой аппарат допускается.'
        : item.status === 'unknown' && item.id === 'face-visibility'
          ? 'Автоматическая модель не может подтвердить, что лицо ничем не закрыто. Вручную проверьте, что видны лоб, оба глаза, нос, рот и подбородок.'
          : item.status === 'unknown' && item.id === 'head-size'
            ? 'Вручную измерьте высоту от макушки (самой верхней точки волос) до нижней точки подбородка. Целевой диапазон — 50–69% высоты кадра.'
            : item.status === 'unknown'
            ? item.detail || 'AI не смог надёжно оценить этот пункт. Сверьте его вручную по официальному шаблону.'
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
 * Convert MediaPipe's hair/person category masks into conservative measurements.
 * Binary category 0 is background and category 1 is hair/person respectively.
 */
/**
 * Convert MediaPipe's hair/person masks into conservative head and background measurements.
 * MediaPipe's pinned HairSegmenter uses 0=background, 1=hair; SelfieSegmenter uses
 * 0=background, 1=person. Confidence masks, when available, suppress uncertain edge pixels.
 */
export function evaluatePhotoSegmentationMasks({
  hairMask = null,
  personMask = null,
  landmarks = null,
  pixelData = null,
  pixelWidth = 0,
  pixelHeight = 0,
} = {}) {
  const validMask = (mask) => mask
    && Number.isInteger(mask.width) && mask.width > 0
    && Number.isInteger(mask.height) && mask.height > 0
    && ArrayBuffer.isView(mask.data)
    && mask.data.length >= mask.width * mask.height;
  if (!validMask(hairMask) || !validMask(personMask)) {
    return { available: false, reason: 'mask-unavailable' };
  }

  const categoryAt = (mask, x, y) => {
    const mx = Math.min(mask.width - 1, Math.max(0, Math.floor(x * mask.width)));
    const my = Math.min(mask.height - 1, Math.max(0, Math.floor(y * mask.height)));
    return my * mask.width + mx;
  };
  const personAt = (x, y) => {
    const index = categoryAt(personMask, x, y);
    const confidence = personMask.foregroundConfidenceData?.[index];
    return Number.isFinite(confidence)
      ? confidence >= 0.38
      : personMask.data[index] === (Number.isInteger(personMask.foregroundCategory) ? personMask.foregroundCategory : 1);
  };
  const hairAt = (x, y) => {
    const index = categoryAt(hairMask, x, y);
    const confidence = hairMask.confidenceData?.[index];
    const hasHair = Number.isFinite(confidence)
      ? confidence >= 0.22
      : hairMask.data[index] === (Number.isInteger(hairMask.foregroundCategory) ? hairMask.foregroundCategory : 1);
    // HairSegmenter is itself a semantic hair mask. Do not intersect it with
    // SelfieSegmenter's person mask: the latter can truncate low-contrast strands
    // near the crown and create an artificially low head-top measurement.
    return hasHair;
  };

  let hairTopY = null;
  let headTopY = null;
  let headTopSource = null;
  let headHeightPct = null;
  let hairBandLeft = null;
  let hairBandRight = null;
  let hairSupport = 0;
  let headSupport = 0;

  if (Array.isArray(landmarks) && landmarks.length >= 455) {
    const forehead = landmarks[10];
    const chin = landmarks[152];
    const cheekLeft = landmarks[234];
    const cheekRight = landmarks[454];
    if ([forehead, chin, cheekLeft, cheekRight].every(point => point
      && Number.isFinite(point.x) && Number.isFinite(point.y))) {
      const faceWidth = Math.abs(cheekRight.x - cheekLeft.x);
      const faceCenter = (cheekLeft.x + cheekRight.x) / 2;
      if (faceWidth > 0.04 && chin.y > forehead.y) {
        // Hair and textured styles often extend well outside the cheek-to-cheek width.
        const bandHalfWidth = faceWidth * 1.08;
        const left = clamp(faceCenter - bandHalfWidth, 0, 1);
        const right = clamp(faceCenter + bandHalfWidth, 0, 1);
        const yEnd = clamp(forehead.y + faceWidth * 0.16, 0, 1);
        const bandWidth = Math.max(1, Math.ceil((right - left) * hairMask.width));
        const maxRows = Math.max(1, Math.min(hairMask.height, Math.ceil(yEnd * hairMask.height)));
        const hairRows = new Uint16Array(maxRows);
        const personRows = new Uint16Array(maxRows);
        const xSamples = Math.max(1, Math.ceil((right - left) * hairMask.width));
        for (let y = 0; y < maxRows; y += 1) {
          const normalizedY = (y + 0.5) / hairMask.height;
          let hairCount = 0;
          let personCount = 0;
          for (let x = 0; x < xSamples; x += 1) {
            const normalizedX = left + (x + 0.5) / xSamples * (right - left);
            if (hairAt(normalizedX, normalizedY)) hairCount += 1;
            if (personAt(normalizedX, normalizedY)) personCount += 1;
          }
          hairRows[y] = hairCount;
          personRows[y] = personCount;
        }

        const findTopRow = (rows, minRatio, supportRows, lookAhead) => {
          const minPixels = Math.max(5, Math.round(xSamples * minRatio));
          for (let y = 0; y < rows.length; y += 1) {
            if (rows[y] < minPixels) continue;
            let supported = 0;
            let totalSupport = 0;
            for (let nextY = y; nextY < Math.min(rows.length, y + lookAhead); nextY += 1) {
              if (rows[nextY] >= minPixels) supported += 1;
              totalSupport += rows[nextY];
            }
            if (supported < supportRows || totalSupport < minPixels * supportRows) continue;
            return { y: y / Math.max(1, rows.length ? (hairMask.height - 1) : 1), support: rows[y] / xSamples };
          }
          return null;
        };

        const hairTop = findTopRow(hairRows, 0.025, 2, 5);
        if (hairTop) {
          hairTopY = hairTop.y;
          headTopY = hairTop.y;
          headTopSource = 'hair-mask';
          hairSupport = hairTop.support;
          headSupport = hairTop.support;
        } else {
          // HairSegmenter may omit light, fine or textured strands. The person silhouette
          // still provides a useful crown estimate, but it remains manual-review only.
          const personTop = findTopRow(personRows, 0.025, 3, 6);
          if (personTop) {
            headTopY = personTop.y;
            headTopSource = 'person-silhouette';
            headSupport = personTop.support;
          }
        }

        hairBandLeft = left;
        hairBandRight = right;
        if (Number.isFinite(headTopY)) {
          const measured = (chin.y - headTopY) * 100;
          if (Number.isFinite(measured) && measured > 0) headHeightPct = measured;
        }
      }
    }
  }

  let backgroundMetrics = null;
  if (
    ArrayBuffer.isView(pixelData)
    && Number.isInteger(pixelWidth) && pixelWidth > 0
    && Number.isInteger(pixelHeight) && pixelHeight > 0
    && pixelData.length >= pixelWidth * pixelHeight * 4
  ) {
    const histogram = new Uint32Array(256);
    const gridSums = new Float64Array(9);
    const gridCounts = new Uint32Array(9);
    let sum = 0;
    let saturationSum = 0;
    let darkCount = 0;
    let sampleCount = 0;

    for (let y = 0; y < pixelHeight; y += 1) {
      const maskY = Math.min(personMask.height - 1, Math.floor((y + 0.5) / pixelHeight * personMask.height));
      for (let x = 0; x < pixelWidth; x += 1) {
        const maskX = Math.min(personMask.width - 1, Math.floor((x + 0.5) / pixelWidth * personMask.width));
        const maskIndex = maskY * personMask.width + maskX;
        const backgroundConfidence = personMask.backgroundConfidenceData?.[maskIndex];
        const foregroundConfidence = personMask.foregroundConfidenceData?.[maskIndex];

        // Prefer the model's confidence channels over byte-encoded category masks.
        // MediaPipe's one-channel SelfieSegmenter can expose a Uint8 mask encoded
        // as 0/255, while the documented class indexes are 0/1. Using the class
        // index against those byte values selects the person instead of the background.
        const isBackground = Number.isFinite(backgroundConfidence)
          ? backgroundConfidence >= 0.58
          : Number.isFinite(foregroundConfidence)
            ? foregroundConfidence <= 0.42
            : personMask.data[maskIndex] === (Number.isInteger(personMask.backgroundCategory) ? personMask.backgroundCategory : 0);
        if (!isBackground) continue;

        const offset = (y * pixelWidth + x) * 4;
        const red = pixelData[offset];
        const green = pixelData[offset + 1];
        const blue = pixelData[offset + 2];
        const luma = clamp(Math.round(0.2126 * red + 0.7152 * green + 0.0722 * blue), 0, 255);
        histogram[luma] += 1;
        const gridX = Math.min(2, Math.floor(x / pixelWidth * 3));
        const gridY = Math.min(2, Math.floor(y / pixelHeight * 3));
        const gridIndex = gridY * 3 + gridX;
        gridSums[gridIndex] += luma;
        gridCounts[gridIndex] += 1;
        sum += luma;
        saturationSum += Math.max(red, green, blue) - Math.min(red, green, blue);
        if (luma < 150) darkCount += 1;
        sampleCount += 1;
      }
    }

    const totalPixels = pixelWidth * pixelHeight;
    if (sampleCount >= Math.max(120, Math.round(totalPixels * 0.08))) {
      const percentile = (fraction) => {
        const target = Math.max(1, Math.ceil(sampleCount * fraction));
        let cumulative = 0;
        for (let value = 0; value < histogram.length; value += 1) {
          cumulative += histogram[value];
          if (cumulative >= target) return value;
        }
        return 255;
      };
      const regionalMeans = [];
      for (let index = 0; index < gridSums.length; index += 1) {
        if (gridCounts[index] >= 8) regionalMeans.push(gridSums[index] / gridCounts[index]);
      }
      const regionalBrightnessSpread = regionalMeans.length >= 4 ? Math.max(...regionalMeans) - Math.min(...regionalMeans) : null;
      backgroundMetrics = {
        sampleCount,
        coverage: sampleCount / totalPixels,
        brightness: sum / sampleCount,
        spread: percentile(0.9) - percentile(0.1),
        regionalBrightnessSpread,
        saturation: saturationSum / sampleCount,
        darkRatio: darkCount / sampleCount,
        confidenceFiltered: Boolean(personMask.backgroundConfidenceData || personMask.foregroundConfidenceData),
      };
    }
  }

  return {
    available: true,
    hairDetected: Number.isFinite(hairTopY),
    headTopDetected: Number.isFinite(headTopY),
    hairTopY,
    headTopY,
    headTopSource,
    headHeightPct,
    hairBandLeft,
    hairBandRight,
    hairSupport,
    headSupport,
    backgroundMetrics,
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
  manualChecks = [],
  colorSpaceObserved = null,
} = {}) {
  const selectedManualChecks = new Set(Array.isArray(manualChecks) ? manualChecks : []);
  const technicalChecks = Array.isArray(technicalReport?.checks) ? technicalReport.checks : [];
  const visualChecks = Array.isArray(visualReport?.checks) ? visualReport.checks : [];
  const checks = [
    ...technicalChecks.map((item) => ({
      id: 'file-' + item.id,
      label: item.label,
      status: item.passed ? 'pass' : 'warning',
      detail: item.detail,
    })),
    ...visualChecks.map((item) => {
      const manualCheckId = PHOTO_MANUAL_CHECK_COVERAGE[item.id] || null;
      const manuallyConfirmed = item.status === 'unknown'
        && manualCheckId !== null
        && selectedManualChecks.has(manualCheckId);
      return {
        ...item,
        manuallyConfirmed,
        manualCheckId: manuallyConfirmed ? manualCheckId : null,
      };
    }),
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

  const manualReviewChecks = PHOTO_MANUAL_CHECKS.map((item) => ({
    id: 'manual-' + item.id,
    label: item.title,
    status: selectedManualChecks.has(item.id) ? 'pass' : 'unknown',
    detail: selectedManualChecks.has(item.id)
      ? 'Пользователь подтвердил этот пункт ручной сверки.'
      : 'Пункт ещё не подтверждён. Проверьте фотографию и отметьте его вручную.',
    manualCheckId: item.id,
  }));
  checks.push(...manualReviewChecks);
  const passedCount = checks.filter((item) => item.status === 'pass' || item.manuallyConfirmed).length;
  const warningCount = checks.filter((item) => item.status === 'warning').length;
  const unknownCount = checks.filter((item) => item.status === 'unknown' && !item.manuallyConfirmed).length;
  const technicalStatus = technicalReport?.technicalStatus === 'pass' ? 'pass' : 'fail';
  const manualCompletedCount = PHOTO_MANUAL_CHECKS.filter(item => selectedManualChecks.has(item.id)).length;
  const manualReview = {
    complete: manualCompletedCount === PHOTO_MANUAL_CHECKS.length,
    completedCount: manualCompletedCount,
    totalCount: PHOTO_MANUAL_CHECKS.length,
    checks: manualReviewChecks,
  };
  const unresolvedUnknownCount = visualChecks.filter((item) => {
    if (item.status !== 'unknown') return false;
    const manualCheckId = PHOTO_MANUAL_CHECK_COVERAGE[item.id];
    return !manualCheckId || !selectedManualChecks.has(manualCheckId);
  }).length + (visualChecks.length ? 0 : 1)
    + (Number.isFinite(compressionRatio) && compressionRatio > 0 ? 0 : 1);
  const finalStatus = technicalStatus !== 'pass' || warningCount > 0
    ? 'warning'
    : !manualReview.complete || unresolvedUnknownCount > 0 ? 'review' : 'pass';

  return {
    checks,
    passedCount,
    warningCount,
    unknownCount,
    technicalStatus,
    manualReview,
    unresolvedUnknownCount,
    finalStatus,
    requirementsVersion: PHOTO_DV_REQUIREMENTS.version,
    requirementsVerifiedOn: PHOTO_DV_REQUIREMENTS.verifiedOn,
    officialSources: PHOTO_DV_REQUIREMENTS.sourceUrls,
    colorSpaceObserved: colorSpaceObserved || 'unknown',
  };
}

/**
 * A file may be downloaded only after the technical checks, explicit warnings,
 * unresolved visual questions, and every required manual confirmation are clear.
 */
export function canDownloadPhotoExport({ audit = null, compressionRatio = null } = {}) {
  return audit?.technicalStatus === 'pass'
    && audit?.finalStatus === 'pass'
    && audit?.manualReview?.complete === true
    && (audit?.unresolvedUnknownCount ?? 1) === 0
    && (audit?.warningCount ?? 1) === 0
    && Number.isFinite(compressionRatio)
    && compressionRatio > 0
    && compressionRatio <= 20;
}

/**
 * Plan a square crop using the official head/eye composition bands.
 * A measured hair mask can refine the top margin; the eye landmarks remain the
 * stable fallback. A person-silhouette estimate is never presented as a measured hairline.
 */
export function getPhotoCropPlan(landmarks, width, height, segmentation = null) {
  if (!Array.isArray(landmarks) || landmarks.length < 455
    || !Number.isFinite(width) || !Number.isFinite(height) || width < 600 || height < 600) return null;

  const top = landmarks[10];
  const chin = landmarks[152];
  const eyeLeft = landmarks[33];
  const eyeRight = landmarks[263];
  const cheekLeft = landmarks[234];
  const cheekRight = landmarks[454];
  if (![top, chin, eyeLeft, eyeRight, cheekLeft, cheekRight].every(point => point
    && Number.isFinite(point.x) && Number.isFinite(point.y))) return null;

  const facialHeight = (chin.y - top.y) * height;
  if (!Number.isFinite(facialHeight) || facialHeight <= 0) return null;

  const source = segmentation?.headTopSource || null;
  const measuredHeadHeight = segmentation?.available
    && (segmentation.headTopDetected ?? segmentation.hairDetected)
    && Number.isFinite(segmentation.headHeightPct)
    && segmentation.headHeightPct > 0
    ? segmentation.headHeightPct / 100 * height
    : null;
  const hasMeasuredHairTop = source === 'hair-mask'
    && Number.isFinite(segmentation?.hairTopY)
    && segmentation.hairTopY >= 0
    && segmentation.hairTopY < chin.y;
  const fullHeadHeight = measuredHeadHeight || facialHeight * 1.18;
  const targetHeadRatio = PHOTO_DV_REQUIREMENTS.composition.targetHeadHeightPct / 100;
  const idealSize = fullHeadHeight / targetHeadRatio;
  const maxSquare = Math.min(width, height);
  if (!Number.isFinite(idealSize) || idealSize > maxSquare + 0.5 || idealSize < 600) return null;
  const size = Math.min(idealSize, maxSquare);

  const faceCenterX = ((cheekLeft.x + cheekRight.x) / 2) * width;
  const eyeY = ((eyeLeft.y + eyeRight.y) / 2) * height;
  const targetEyeLineFromTop = PHOTO_DV_REQUIREMENTS.composition.targetEyeLineFromTopPct / 100;
  const yFromEyes = eyeY - size * targetEyeLineFromTop;
  const yFromHair = hasMeasuredHairTop
    ? segmentation.hairTopY * height - size * (1 - targetHeadRatio) / 2
    : null;
  const verticalAnchorDeltaPct = Number.isFinite(yFromHair)
    ? Math.abs(yFromHair - yFromEyes) / size * 100
    : null;
  // Hair segmentation is useful only when it agrees reasonably with eye geometry.
  // When the two anchors disagree, prefer the eye line and flag manual review.
  const verticalAnchorConflict = Number.isFinite(verticalAnchorDeltaPct) && verticalAnchorDeltaPct > 6;
  const preferredY = Number.isFinite(yFromHair) && !verticalAnchorConflict
    ? yFromEyes * 0.65 + yFromHair * 0.35
    : yFromEyes;
  const x = clamp(faceCenterX - size / 2, 0, width - size);
  const y = clamp(preferredY, 0, height - size);

  return {
    x,
    y,
    size,
    fullHeadHeight,
    targetHeadRatio,
    targetEyeLineFromBottom: 1 - targetEyeLineFromTop,
    targetEyeLineFromTop,
    hairlineEstimateApplied: !hasMeasuredHairTop,
    detectedHeadHeight: measuredHeadHeight,
    headTopSource: source,
    verticalAnchorDeltaPct,
    verticalAnchorConflict,
  };
}

/**
 * Apply the editor's zoom and pan to the same square crop used for JPEG export.
 * The preview and export both consume this result so the visible frame cannot drift
 * from the downloaded image.
 */
export function getAdjustedPhotoCropPlan(baseCrop, width, height, zoom = 1, shift = {}) {
  if (!baseCrop || !Number.isFinite(baseCrop.size) || baseCrop.size <= 0
    || !Number.isFinite(width) || !Number.isFinite(height) || width < 600 || height < 600) return null;

  const maxSquare = Math.min(width, height);
  const minZoom = Math.max(0.85, baseCrop.size / maxSquare);
  const maxZoom = Math.max(minZoom, Math.min(1.25, baseCrop.size / 600));
  const requestedZoom = Number.isFinite(zoom) ? zoom : 1;
  const appliedZoom = Math.max(minZoom, Math.min(maxZoom, requestedZoom));
  const cropSize = Math.min(maxSquare, baseCrop.size / appliedZoom);
  if (!Number.isFinite(cropSize) || cropSize < 600) return null;

  const shiftX = Math.max(-10, Math.min(10, Number.isFinite(shift?.x) ? shift.x : 0));
  const shiftY = Math.max(-10, Math.min(10, Number.isFinite(shift?.y) ? shift.y : 0));
  const centeredX = baseCrop.x + (baseCrop.size - cropSize) / 2;
  const centeredY = baseCrop.y + (baseCrop.size - cropSize) / 2;
  const x = Math.max(0, Math.min(width - cropSize, centeredX + shiftX * baseCrop.size / 100));
  const y = Math.max(0, Math.min(height - cropSize, centeredY + shiftY * baseCrop.size / 100));

  return {
    ...baseCrop,
    x,
    y,
    size: cropSize,
    zoom: baseCrop.size / cropSize,
    minZoom,
    maxZoom,
    shift: {
      x: ((x - centeredX) / baseCrop.size) * 100,
      y: ((y - centeredY) / baseCrop.size) * 100,
    },
  };
}

/** Measurements of the exact square crop currently shown in the editor. */
export function getPhotoCropMetrics(landmarks, crop, width, height) {
  if (!Array.isArray(landmarks) || landmarks.length < 455 || !crop
    || !Number.isFinite(crop.size) || crop.size <= 0) return null;

  const top = landmarks[10];
  const chin = landmarks[152];
  const eyeLeft = landmarks[33];
  const eyeRight = landmarks[263];
  const cheekLeft = landmarks[234];
  const cheekRight = landmarks[454];
  if (![top, chin, eyeLeft, eyeRight, cheekLeft, cheekRight]
    .every(point => point && Number.isFinite(point.x) && Number.isFinite(point.y))) return null;

  const fullHeadHeight = Number.isFinite(crop.fullHeadHeight)
    ? crop.fullHeadHeight
    : (chin.y - top.y) * height * 1.18;
  const eyeY = ((eyeLeft.y + eyeRight.y) / 2) * height;
  const faceCenterX = ((cheekLeft.x + cheekRight.x) / 2) * width;
  const eyeLineFromTopPct = ((eyeY - crop.y) / crop.size) * 100;
  const centerXPct = ((faceCenterX - crop.x) / crop.size) * 100;
  const headHeightPct = (fullHeadHeight / crop.size) * 100;
  if (![fullHeadHeight, eyeLineFromTopPct, centerXPct, headHeightPct].every(Number.isFinite)) return null;

  const composition = PHOTO_DV_REQUIREMENTS.composition;
  const headHeightEstimated = crop.hairlineEstimateApplied === true;
  const headHeightStatus = headHeightEstimated
    ? 'unknown'
    : headHeightPct >= composition.headHeightMinPct && headHeightPct <= composition.headHeightMaxPct
      ? 'pass' : 'warning';
  const eyeLineStatus = eyeLineFromTopPct >= composition.eyeLineFromTopMinPct
    && eyeLineFromTopPct <= composition.eyeLineFromTopMaxPct ? 'pass' : 'warning';
  const centerOffsetPct = Math.abs(centerXPct - 50);
  const centeringStatus = centerOffsetPct <= 4.5 ? 'pass' : 'review';

  return {
    headHeightPct,
    eyeLineFromTopPct,
    eyeLineFromBottomPct: 100 - eyeLineFromTopPct,
    centerXPct,
    centerOffsetPct,
    headHeightEstimated,
    headTopSource: crop.headTopSource || null,
    verticalAnchorDeltaPct: Number.isFinite(crop.verticalAnchorDeltaPct) ? crop.verticalAnchorDeltaPct : null,
    verticalAnchorConflict: crop.verticalAnchorConflict === true,
    headHeightStatus,
    eyeLineStatus,
    centeringStatus,
    withinOfficialCompositionBands: headHeightStatus === 'pass' && eyeLineStatus === 'pass',
  };
}
