import { analyzePhotoPixels, evaluatePhotoMetadata, evaluatePhotoVisual } from './photo-checker.mjs';
import { analyzePhotoAccessories, PHOTO_ACCESSORY_MODEL_MANIFEST } from './photo-accessory-inference.mjs';
import {
  analyzePhotoSegmentation,
  detectPhotoFace,
  isConstrainedPhotoDevice,
  isPhotoAccessoryModelDeviceSupported,
  PHOTO_MODEL_MANIFEST,
} from './photo-vision.mjs';

export const DV_SMART_PHOTO_ENGINE = 'DV Smart Photo Validator';
export const DV_SMART_PHOTO_ENGINE_VERSION = '2.3.0-stage-e';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const PHOTO_ACCESSORY_MODEL_ENABLED = process.env.NEXT_PUBLIC_DV_PHOTO_ACCESSORY_MODEL_ENABLED === 'true';
const toDegrees = (value) => value * 180 / Math.PI;

function reportProgress(onProgress, update) {
  if (typeof onProgress !== 'function') return;
  try {
    onProgress(update);
  } catch {
    // UI observers must never interrupt photo analysis.
  }
}

/**
 * Convert MediaPipe's 4x4 facial transformation matrix into Euler angles.
 * The result is a model estimate, not an independent government acceptance criterion.
 */
export function getFacePoseMetrics(matrix) {
  const raw = matrix && matrix.data ? matrix.data : matrix;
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

/** Run available checks on the device. Image bytes are not sent to DV Navigator servers. */
export async function analyzeDvSmartPhoto({
  image,
  fileName = '',
  fileSizeBytes = 0,
  jpegSignature = false,
  onProgress,
  allowMediaPipeMetrics = false,
} = {}) {
  const width = image && (image.naturalWidth || image.videoWidth || image.width) || null;
  const height = image && (image.naturalHeight || image.videoHeight || image.height) || null;
  const technicalReport = evaluatePhotoMetadata({
    jpegSignature: Boolean(jpegSignature),
    sizeBytes: Number(fileSizeBytes),
    width,
    height,
    readable: Boolean(image && width && height),
  });

  if (!image || !width || !height) {
    const visualReport = evaluatePhotoVisual({ faceDetectionAvailable: false });
    reportProgress(onProgress, {
      stage: 'unreadable',
      label: 'Изображение не удалось декодировать',
      percent: 100,
    });
    return {
      engine: DV_SMART_PHOTO_ENGINE,
      engineVersion: DV_SMART_PHOTO_ENGINE_VERSION,
      modelVersions: { ...PHOTO_MODEL_MANIFEST, accessoryModel: PHOTO_ACCESSORY_MODEL_ENABLED ? PHOTO_ACCESSORY_MODEL_MANIFEST : null },
      analysisMode: 'unavailable',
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
  if (!allowMediaPipeMetrics) {
    faceDetection = {
      available: false,
      faceCount: 0,
      landmarks: null,
      blendshapes: [],
      faceTransformMatrix: null,
      error: 'mediapipe-metrics-consent-required',
    };
  } else {
    reportProgress(onProgress, {
      stage: 'face-model',
      label: 'Подготавливаем локальную модель лица',
      percent: 8,
    });
    try {
      faceDetection = await detectPhotoFace(image, { onProgress });
    } catch (error) {
      faceDetection = {
        available: false,
        faceCount: 0,
        landmarks: null,
        blendshapes: [],
        faceTransformMatrix: null,
        error: error && error.message ? error.message : 'face-model-unavailable',
      };
    }
  }

  reportProgress(onProgress, {
    stage: 'pixel-analysis',
    label: 'Оцениваем резкость, экспозицию и фон',
    percent: 64,
  });
  let pixelMetrics = null;
  try {
    pixelMetrics = analyzePhotoPixels(image, faceDetection.landmarks);
  } catch {
    pixelMetrics = null;
  }

  const constrainedDevice = isConstrainedPhotoDevice();
  let segmentation;
  if (!allowMediaPipeMetrics) {
    segmentation = { available: false, reason: 'metrics-consent-not-granted' };
  } else if (constrainedDevice) {
    segmentation = { available: false, reason: 'constrained-device' };
  } else {
    reportProgress(onProgress, {
      stage: 'segmentation-model',
      label: 'Подготавливаем локальную сегментацию волос и фона',
      percent: 70,
    });
    try {
      segmentation = await analyzePhotoSegmentation(image, faceDetection.landmarks, { onProgress });
    } catch (error) {
      segmentation = {
        available: false,
        error: error && error.message ? error.message : 'segmentation-unavailable',
      };
    }
  }

  const accessoryDeviceSupported = isPhotoAccessoryModelDeviceSupported();
  let accessoryAnalysis = {
    available: false,
    reason: !PHOTO_ACCESSORY_MODEL_ENABLED
      ? 'feature-disabled'
      : !allowMediaPipeMetrics
        ? 'metrics-consent-not-granted'
        : !accessoryDeviceSupported
          ? 'constrained-device'
          : faceDetection.faceCount !== 1 || !faceDetection.landmarks
            ? 'single-face-landmarks-unavailable'
            : 'accessory-model-not-run',
    calibrated: false,
  };
  if (PHOTO_ACCESSORY_MODEL_ENABLED && allowMediaPipeMetrics && accessoryDeviceSupported
    && faceDetection.available && faceDetection.faceCount === 1 && faceDetection.landmarks) {
    reportProgress(onProgress, {
      stage: 'accessory-model',
      label: 'Локально проверяем дополнительные признаки лица',
      percent: 92,
    });
    accessoryAnalysis = await analyzePhotoAccessories(image, faceDetection.landmarks, { onProgress });
  }

  const facePose = getFacePoseMetrics(faceDetection.faceTransformMatrix);
  const visualReport = evaluatePhotoVisual({
    faceDetectionAvailable: faceDetection.available,
    faceCount: faceDetection.faceCount,
    landmarks: faceDetection.landmarks,
    blendshapes: faceDetection.blendshapes,
    pixelMetrics,
    segmentation,
    facePose,
    accessoryAnalysis,
  });

  const analysisMode = !allowMediaPipeMetrics
    ? 'pixel-only'
    : constrainedDevice
      ? 'reduced-device'
      : faceDetection.available && segmentation.available ? 'full' : 'fallback';
  const messageParts = [];
  if (!allowMediaPipeMetrics) {
    messageParts.push('Модели MediaPipe не запускались: согласие на отправку технических метрик SDK в Google не предоставлено. Выполнены только локальные пиксельные проверки; остальные критерии требуют ручной сверки.');
  } else if (!faceDetection.available) {
    messageParts.push('Модель распознавания лица недоступна.');
  } else if (faceDetection.faceCount === 1) {
    messageParts.push('Найдено одно лицо.');
  } else if (faceDetection.faceCount > 1) {
    messageParts.push('Обнаружено несколько лиц.');
  } else {
    messageParts.push('Лицо не распознано.');
  }
  if (facePose.available) {
    messageParts.push('Положение головы оценено в 3D.');
  } else {
    messageParts.push('3D-положение головы не определено.');
  }
  if (!allowMediaPipeMetrics) {
    messageParts.push('Контур волос и сегментация фона не запускались; проверьте эти пункты вручную.');
  } else if (segmentation.available) {
    messageParts.push('Проверены контур волос и фон.');
  } else if (constrainedDevice) {
    messageParts.push('Для стабильной работы на этом устройстве сегментация волос и фона отключена; соответствующие пункты требуют ручной проверки.');
  } else {
    messageParts.push('Модель сегментации недоступна; соответствующие пункты требуют ручной проверки.');
  }
  if (analysisMode === 'fallback') {
    messageParts.push('Включён резервный локальный режим: доступны только успешно загруженные модели и пиксельные проверки. Непроверенные критерии не считаются пройденными.');
  }

  reportProgress(onProgress, {
    stage: 'complete',
    label: 'Анализ завершён',
    percent: 100,
  });
  return {
    engine: DV_SMART_PHOTO_ENGINE,
    engineVersion: DV_SMART_PHOTO_ENGINE_VERSION,
    modelVersions: { ...PHOTO_MODEL_MANIFEST, accessoryModel: PHOTO_ACCESSORY_MODEL_ENABLED ? PHOTO_ACCESSORY_MODEL_MANIFEST : null },
    analysisMode,
    fileName,
    technicalReport,
    faceDetection,
    facePose,
    segmentation,
    accessoryAnalysis,
    pixelMetrics,
    visualReport,
    message: messageParts.join(' '),
  };
}
