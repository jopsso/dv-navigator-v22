const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * Conservative live-only checks. Face width is a framing hint, not an official
 * head-height measurement. Missing camera metrics never count as a failure.
 */
export function getPhotoLiveQualityGuidance({
  faceWidthRatio = null,
  sharpnessScore = null,
  clippedDarkRatio = null,
  clippedLightRatio = null,
  faceBrightness = null,
  faceLightDifference = null,
} = {}) {
  if (Number.isFinite(faceWidthRatio)) {
    if (faceWidthRatio < 0.18) {
      return {
        status: 'warning',
        message: 'Немного приблизьтесь к камере',
        detail: 'Лицо занимает мало места в кадре. Подойдите ближе, сохраняя макушку и подбородок внутри изображения.',
        reason: 'face-too-small',
      };
    }
    if (faceWidthRatio > 0.5) {
      return {
        status: 'warning',
        message: 'Немного отодвиньтесь от камеры',
        detail: 'Лицо слишком крупно в кадре. Отодвиньтесь, чтобы оставить свободное пространство над головой и под подбородком.',
        reason: 'face-too-large',
      };
    }
  }

  // The threshold is deliberately conservative: only very weak edge detail
  // triggers a live warning; final sharpness is evaluated again on the JPEG.
  if (Number.isFinite(sharpnessScore) && sharpnessScore < 4.5) {
    return {
      status: 'warning',
      message: 'Проверьте фокус камеры',
      detail: 'Контуры лица выглядят размытыми. Держите телефон неподвижно, протрите объектив и дайте камере сфокусироваться на лице.',
      reason: 'possible-blur',
    };
  }

  if (Number.isFinite(faceBrightness) && (faceBrightness < 38 || faceBrightness > 248)) {
    return {
      status: 'warning',
      message: faceBrightness < 38 ? 'Добавьте мягкого света на лицо' : 'Уменьшите пересвет на лице',
      detail: 'Область лица выглядит почти полностью затемнённой или пересвеченной. Используйте мягкий рассеянный свет, избегайте прямого солнца и резкого контрового света.',
      reason: 'face-exposure',
    };
  }

  const darkClip = Number.isFinite(clippedDarkRatio) ? clippedDarkRatio : 0;
  const lightClip = Number.isFinite(clippedLightRatio) ? clippedLightRatio : 0;
  if (darkClip > 0.18 || lightClip > 0.18) {
    return {
      status: 'warning',
      message: 'Избегайте слишком тёмного или пересвеченного кадра',
      detail: 'В изображении много почти полностью чёрных или белых пикселей. Используйте мягкий рассеянный свет и избегайте прямого солнца.',
      reason: 'clipped-exposure',
    };
  }

  if (Number.isFinite(faceLightDifference) && faceLightDifference > 58) {
    return {
      status: 'warning',
      message: 'Выровняйте освещение лица',
      detail: 'Одна сторона лица заметно темнее другой. Повернитесь к мягкому источнику света, не ставьте яркое окно за спиной.',
      reason: 'uneven-face-light',
    };
  }

  return null;
}

/**
 * Analyze a tiny downscaled camera frame locally. The face ROI is based on
 * cheek, forehead and chin landmarks; this is a focus/light heuristic only.
 */
export function measurePhotoLiveFrame({ pixelData, width, height, landmarks = null, frameAspectRatio = 1 } = {}) {
  if (
    !ArrayBuffer.isView(pixelData)
    || !Number.isInteger(width) || width < 8
    || !Number.isInteger(height) || height < 8
    || pixelData.length < width * height * 4
  ) {
    return null;
  }

  const luma = new Float32Array(width * height);
  let total = 0;
  let clippedDark = 0;
  let clippedLight = 0;
  for (let index = 0; index < width * height; index += 1) {
    const offset = index * 4;
    const value = 0.2126 * pixelData[offset]
      + 0.7152 * pixelData[offset + 1]
      + 0.0722 * pixelData[offset + 2];
    luma[index] = value;
    total += value;
    if (value <= 8) clippedDark += 1;
    if (value >= 247) clippedLight += 1;
  }

  const cornerSize = Math.max(3, Math.round(Math.min(width, height) * 0.14));
  const cornerValues = [];
  const cornerSaturation = [];
  for (const [startX, startY] of [
    [0, 0],
    [width - cornerSize, 0],
    [0, height - cornerSize],
    [width - cornerSize, height - cornerSize],
  ]) {
    let valueSum = 0;
    let saturationSum = 0;
    let count = 0;
    for (let y = startY; y < startY + cornerSize; y += 1) {
      for (let x = startX; x < startX + cornerSize; x += 1) {
        const offset = (y * width + x) * 4;
        const red = pixelData[offset];
        const green = pixelData[offset + 1];
        const blue = pixelData[offset + 2];
        valueSum += luma[y * width + x];
        saturationSum += Math.max(red, green, blue) - Math.min(red, green, blue);
        count += 1;
      }
    }
    cornerValues.push(valueSum / Math.max(1, count));
    cornerSaturation.push(saturationSum / Math.max(1, count));
  }

  const result = {
    brightness: total / (width * height),
    backgroundBrightness: cornerValues.reduce((sum, value) => sum + value, 0) / cornerValues.length,
    backgroundSpread: Math.max(...cornerValues) - Math.min(...cornerValues),
    backgroundSaturation: cornerSaturation.reduce((sum, value) => sum + value, 0) / cornerSaturation.length,
    clippedDarkRatio: clippedDark / (width * height),
    clippedLightRatio: clippedLight / (width * height),
    sharpnessScore: null,
    faceBrightness: null,
    faceClippedDarkRatio: null,
    faceClippedLightRatio: null,
    faceLightDifference: null,
  };

  if (!Array.isArray(landmarks) || landmarks.length < 455) return result;
  const forehead = landmarks[10];
  const chin = landmarks[152];
  const cheekLeft = landmarks[234];
  const cheekRight = landmarks[454];
  if (![forehead, chin, cheekLeft, cheekRight].every(point =>
    point && Number.isFinite(point.x) && Number.isFinite(point.y))) return result;

  const sourceFaceWidthRatio = Math.abs(cheekRight.x - cheekLeft.x);
  const aspect = Number.isFinite(frameAspectRatio) && frameAspectRatio > 0 ? frameAspectRatio : 1;
  // The preview is square with object-fit: cover. A landscape source is cropped
  // horizontally, so express face width against the visible viewport, not the
  // uncropped source frame. Portrait sources keep the full frame width.
  const faceWidthRatio = sourceFaceWidthRatio * Math.max(1, aspect);
  result.faceWidthRatio = faceWidthRatio;
  result.sourceFaceWidthRatio = sourceFaceWidthRatio;
  if (sourceFaceWidthRatio <= 0.04 || chin.y <= forehead.y) return result;

  const centerX = (cheekLeft.x + cheekRight.x) / 2;
  // Keep pixel-region padding in source-frame coordinates. Only the framing
  // ratio above is transformed to the square preview's visible viewport.
  const left = clamp(Math.floor((Math.min(cheekLeft.x, cheekRight.x) - sourceFaceWidthRatio * 0.12) * width), 1, width - 2);
  const right = clamp(Math.ceil((Math.max(cheekLeft.x, cheekRight.x) + sourceFaceWidthRatio * 0.12) * width), left + 2, width - 1);
  const top = clamp(Math.floor((forehead.y - sourceFaceWidthRatio * 0.12) * height), 1, height - 2);
  const bottom = clamp(Math.ceil((chin.y + sourceFaceWidthRatio * 0.08) * height), top + 2, height - 1);

  let leftLight = 0;
  let rightLight = 0;
  let leftCount = 0;
  let rightCount = 0;
  let laplacianSum = 0;
  let laplacianSquareSum = 0;
  let laplacianCount = 0;
  const splitX = centerX * width;
  const faceX0 = clamp(Math.floor(Math.min(cheekLeft.x, cheekRight.x) * width), 0, width - 1);
  const faceX1 = clamp(Math.ceil(Math.max(cheekLeft.x, cheekRight.x) * width), faceX0 + 1, width);
  const faceY0 = clamp(Math.floor(forehead.y * height), 0, height - 1);
  const faceY1 = clamp(Math.ceil(chin.y * height), faceY0 + 1, height);
  let faceLumaSum = 0;
  let facePixelCount = 0;
  let faceDarkClipCount = 0;
  let faceLightClipCount = 0;

  for (let y = faceY0; y < faceY1; y += 1) {
    for (let x = faceX0; x < faceX1; x += 1) {
      const value = luma[y * width + x];
      faceLumaSum += value;
      facePixelCount += 1;
      if (value <= 8) faceDarkClipCount += 1;
      if (value >= 247) faceLightClipCount += 1;
    }
  }

  if (facePixelCount > 0) {
    result.faceBrightness = faceLumaSum / facePixelCount;
    result.faceClippedDarkRatio = faceDarkClipCount / facePixelCount;
    result.faceClippedLightRatio = faceLightClipCount / facePixelCount;
  }

  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const value = luma[y * width + x];
      if (x < splitX) {
        leftLight += value;
        leftCount += 1;
      } else {
        rightLight += value;
        rightCount += 1;
      }
      if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
        const index = y * width + x;
        const laplacian = 4 * value
          - luma[index - 1] - luma[index + 1]
          - luma[index - width] - luma[index + width];
        laplacianSum += laplacian;
        laplacianSquareSum += laplacian * laplacian;
        laplacianCount += 1;
      }
    }
  }

  if (leftCount > 0 && rightCount > 0) {
    result.faceLightDifference = Math.abs(leftLight / leftCount - rightLight / rightCount);
  }
  if (laplacianCount > 0) {
    const mean = laplacianSum / laplacianCount;
    result.sharpnessScore = Math.max(0, laplacianSquareSum / laplacianCount - mean * mean);
  }

  return result;
}

const FACE_OUTLINE_LANDMARKS = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
  397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
  172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];

/** Map the face oval into the square, mirrored camera preview (object-fit:cover). */
export function getPhotoLiveFaceOutline(landmarks, frameAspectRatio = 1) {
  if (!Array.isArray(landmarks) || landmarks.length < 455) return '';
  const aspect = Number.isFinite(frameAspectRatio) && frameAspectRatio > 0 ? frameAspectRatio : 1;
  const points = [];
  for (const index of FACE_OUTLINE_LANDMARKS) {
    const point = landmarks[index];
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return '';
    let x = point.x;
    let y = point.y;
    if (aspect > 1) {
      const visibleWidth = 1 / aspect;
      x = (x - (1 - visibleWidth) / 2) / visibleWidth;
    } else if (aspect < 1) {
      const visibleHeight = aspect;
      y = (y - (1 - visibleHeight) / 2) / visibleHeight;
    }
    // The front-camera preview is mirrored with CSS scaleX(-1).
    x = 1 - x;
    points.push(Math.round(x * 1000) + ',' + Math.round(y * 1000));
  }
  return points.join(' ');
}

/** Return the live eye-line position inside the square camera preview, in %. */
export function getPhotoLiveEyeLinePosition(landmarks, frameAspectRatio = 1) {
  if (!Array.isArray(landmarks) || landmarks.length < 264) return null;
  const leftEye = landmarks[33];
  const rightEye = landmarks[263];
  if (![leftEye, rightEye].every(point => point && Number.isFinite(point.y))) return null;
  const aspect = Number.isFinite(frameAspectRatio) && frameAspectRatio > 0 ? frameAspectRatio : 1;
  let y = (leftEye.y + rightEye.y) / 2;
  if (aspect < 1) {
    const visibleHeight = aspect;
    y = (y - (1 - visibleHeight) / 2) / visibleHeight;
  }
  if (!Number.isFinite(y) || y < 0 || y > 1) return null;
  return Math.round(y * 1000) / 10;
}

