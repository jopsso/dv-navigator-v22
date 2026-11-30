import { analyzePhotoPixels, evaluatePhotoMetadata, evaluatePhotoVisual } from './photo-checker.mjs';
import { analyzePhotoSegmentation, detectPhotoFace } from './photo-vision.mjs';

export const DV_SMART_PHOTO_ENGINE = 'DV Smart Photo Validator';
export const DV_SMART_PHOTO_ENGINE_VERSION = '2.0.0';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const toDegrees = (value) => value * 180 / Math.PI;

/**
 * Convert MediaPipe's 4x4 facial transformation matrix into Euler angles.
 * The result is a model estimate, not an independent government acceptance criterion.
 */
export function getFacePoseMetrics(matrix) {
  const raw = matrix?.data ?? matrix;
  if ((!Array.isArray(raw) && !ArrayBuffer.isView(raw)) || raw.length !== 16) {
    return { available: false, reason: 'pose-matrix-unavailable' };
  }
  if (matrix && typeof matrix === 'object') {
    if ((matrix.rows && matrix.rows !== 4) || (matrix.columns && matrix.columns !== 4)) {
      return { available: false, reason: 'pose-matrix-dimensions' };
    }
  }

  const values = Array.from(raw, Number);
  if (!values.every(Number.isFinite)) return { available: false, reason: 'pose-matrix-not-finite' };

  // Normalize matrix basis vectors to remove scale before extracting rotation.
  const sx = Math.hypot(values[0], values[1], values[2]);
  const sy = Math.hypot(values[4], values[5], values[6]);
  const sz = Math.hypot(values[8], values[9], values[10]);
  if (Math.min(sx, sy, sz) < 1e-6) return { available: false, reason: 'pose-matrix-degenerate' };

  const r00 = values[0] / sx;
  const r10 = values[1] / sx;
  const r20 = values[2] / sx;
  const r21 = values[6] / sy;
  const r22 = values[10] / sz;
  const yaw = Math.asin(clamp(-r20, -1, 1));
  const pitch = Math.atan2(r21, r22);
  const roll = Math.atan2(r10, r00);
  const angles = [yaw, pitch, roll].map(toDegrees);
  if (!angles.every(Number.isFinite)) return { available: false, reason: 'pose-angle-invalid' };

  return {
    available: true,
    source: 'mediapipe-3d-face-transform',
    yawDegrees: angles[0],
    pitchDegrees: angles[1],
    rollDegrees: angles[2],
  };
}

/** Run all available checks locally, without uploading the image. */
export async function analyzeDvSmartPhoto({
  image,
  fileName = '',
  fileSizeBytes = 0,
  jpegSignature = false,
} = {}) {
  const width = image?.naturalWidth || image?.videoWidth || image?.width || null;
  const height = image?.naturalHeight || image?.videoHeight || image?.height || null;
  const technicalReport = evaluatePhotoMetadata({
    jpegSignature: Boolean(jpegSignature),
    sizeBytes: Number(fileSizeBytes),
    width,
    height,
    readable: Boolean(image && width && height),
  });

  if (!image || !width || !height) {
    const visualReport = evaluatePhotoVisual({ faceDetectionAvailable: false });
    return {
      engine: DV_SMART_PHOTO_ENGINE,
      engineVersion: DV_SMART_PHOTO_ENGINE_VERSION,
      fileName,
      technicalReport,
      faceDetection: { available: false, faceCount: 0, landmarks: null, blendshapes: [], faceTransformMatrix: null },
      facePose: { available: false, reason: 'image-unreadable' },
      segmentation: { available: false },
      pixelMetrics: null,
      visualReport,
      message: 'Изображение не удалось декодировать. Попробуйте сохранить его заново в JPEG или выбрать другой файл.',
    };
  }

  let faceDetection;
  try {
    faceDetection = await detectPhotoFace(image);
  } catch (error) {
    faceDetection = {
      available: false,
      faceCount: 0,
      landmarks: null,
      blendshapes: [],
      faceTransformMatrix: null,
      error: error?.message || 'face-model-unavailable',
    };
  }

  const [pixelOutcome, segmentationOutcome] = await Promise.allSettled([
    Promise.resolve().then(() => analyzePhotoPixels(image, faceDetection.landmarks)),
    analyzePhotoSegmentation(image, faceDetection.landmarks),
  ]);
  const pixelMetrics = pixelOutcome.status === 'fulfilled' ? pixelOutcome.value : null;
  const segmentation = segmentationOutcome.status === 'fulfilled'
    ? segmentationOutcome.value
    : { available: false, error: segmentationOutcome.reason?.message || 'segmentation-unavailable' };

  const facePose = getFacePoseMetrics(faceDetection.faceTransformMatrix);
  const visualReport = evaluatePhotoVisual({
    faceDetectionAvailable: faceDetection.available,
    faceCount: faceDetection.faceCount,
    landmarks: faceDetection.landmarks,
    blendshapes: faceDetection.blendshapes,
    pixelMetrics,
    segmentation,
    facePose,
  });

  const messageParts = [];
  if (!faceDetection.available) messageParts.push('Модель распознавания лица недоступна.');
  else if (faceDetection.faceCount === 1) messageParts.push('Найдено одно лицо.');
  else if (faceDetection.faceCount > 1) messageParts.push('Обнаружено несколько лиц.');
  else messageParts.push('Лицо не распознано.');
  if (facePose.available) messageParts.push('Положение головы оценено в 3D.');
  else messageParts.push('3D-положение головы не определено.');
  if (segmentation.available) messageParts.push('Проверены контур волос и фон.');
  else messageParts.push('Сегментация волос/фона недоступна.');

  return {
    engine: DV_SMART_PHOTO_ENGINE,
    engineVersion: DV_SMART_PHOTO_ENGINE_VERSION,
    fileName,
    technicalReport,
    faceDetection,
    facePose,
    segmentation,
    pixelMetrics,
    visualReport,
    message: messageParts.join(' '),
  };
}
