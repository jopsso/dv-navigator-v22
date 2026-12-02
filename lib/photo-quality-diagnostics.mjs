const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function rectFromLandmarks(landmarks, indices, width, height, padX = 0, padY = 0) {
  if (!Array.isArray(landmarks) || !indices.length) return null;
  const points = indices.map(index => landmarks[index]);
  if (!points.every(point => point && Number.isFinite(point.x) && Number.isFinite(point.y))) return null;

  const xs = points.map(point => point.x * width);
  const ys = points.map(point => point.y * height);
  const left = clamp(Math.floor(Math.min(...xs) - padX), 1, width - 2);
  const right = clamp(Math.ceil(Math.max(...xs) + padX), left + 1, width - 1);
  const top = clamp(Math.floor(Math.min(...ys) - padY), 1, height - 2);
  const bottom = clamp(Math.ceil(Math.max(...ys) + padY), top + 1, height - 1);
  if (right - left < 5 || bottom - top < 5) return null;
  return { left, top, right, bottom };
}

/**
 * Variance of the four-neighbour Laplacian inside a normalized ROI.
 * It is a diagnostic signal only: scores depend on source resolution,
 * downsampling, camera sharpening and image content.
 */
export function measureLaplacianSharpness(luma, width, height, rect) {
  if (
    !ArrayBuffer.isView(luma)
    || !Number.isInteger(width) || width < 3
    || !Number.isInteger(height) || height < 3
    || luma.length < width * height
    || !rect
  ) return { available: false, reason: 'invalid-region' };

  const left = clamp(Math.floor(rect.left), 1, width - 2);
  const right = clamp(Math.ceil(rect.right), left + 1, width - 1);
  const top = clamp(Math.floor(rect.top), 1, height - 2);
  const bottom = clamp(Math.ceil(rect.bottom), top + 1, height - 1);
  let sum = 0;
  let sumSquares = 0;
  let sampleCount = 0;

  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const index = y * width + x;
      const value = luma[index - 1] + luma[index + 1]
        + luma[index - width] + luma[index + width] - 4 * luma[index];
      sum += value;
      sumSquares += value * value;
      sampleCount += 1;
    }
  }

  if (sampleCount < 16) return { available: false, reason: 'insufficient-region-samples', sampleCount };
  const mean = sum / sampleCount;
  const variance = Math.max(0, sumSquares / sampleCount - mean * mean);
  return { available: true, value: variance, sampleCount, method: 'laplacian-variance' };
}

/**
 * Adds independent face/eye sharpness signals to the existing whole-frame
 * analysis. These measurements are not PASS/FAIL thresholds until calibrated
 * on a representative, consented and independently labelled DV-photo set.
 */
export function measurePhotoRegionSharpness({ luma, width, height, landmarks } = {}) {
  if (
    !ArrayBuffer.isView(luma)
    || !Number.isInteger(width) || width < 3
    || !Number.isInteger(height) || height < 3
    || luma.length < width * height
    || !Array.isArray(landmarks) || landmarks.length < 455
  ) {
    return {
      available: false,
      reason: 'face-landmarks-unavailable',
      face: { available: false, reason: 'face-landmarks-unavailable' },
      leftEye: { available: false, reason: 'face-landmarks-unavailable' },
      rightEye: { available: false, reason: 'face-landmarks-unavailable' },
    };
  }

  const facePoints = [10, 152, 234, 454];
  const faceWidth = Math.abs((landmarks[454]?.x - landmarks[234]?.x) * width);
  const faceHeight = Math.abs((landmarks[152]?.y - landmarks[10]?.y) * height);
  const faceRect = rectFromLandmarks(
    landmarks,
    facePoints,
    width,
    height,
    faceWidth * 0.1,
    faceHeight * 0.08,
  );
  const leftEyeRect = rectFromLandmarks(
    landmarks,
    [33, 133, 159, 145],
    width,
    height,
    faceWidth * 0.025,
    faceWidth * 0.075,
  );
  const rightEyeRect = rectFromLandmarks(
    landmarks,
    [263, 362, 386, 374],
    width,
    height,
    faceWidth * 0.025,
    faceWidth * 0.075,
  );

  const face = measureLaplacianSharpness(luma, width, height, faceRect);
  const leftEye = measureLaplacianSharpness(luma, width, height, leftEyeRect);
  const rightEye = measureLaplacianSharpness(luma, width, height, rightEyeRect);
  const eyeValues = [leftEye, rightEye].filter(item => item.available).map(item => item.value);

  return {
    available: face.available || eyeValues.length > 0,
    source: 'local-laplacian-roi',
    face,
    leftEye,
    rightEye,
    meanEyeSharpness: eyeValues.length ? eyeValues.reduce((sum, value) => sum + value, 0) / eyeValues.length : null,
    minimumEyeSharpness: eyeValues.length ? Math.min(...eyeValues) : null,
    calibrated: false,
  };
}
