import { evaluatePhotoSegmentationMasks } from './photo-checker.mjs';

let visionRuntimePromise;
let faceLandmarkerPromise;
let photoSegmentersPromise;

export const PHOTO_MODEL_MANIFEST = Object.freeze({
  tasksVision: Object.freeze({ version: '1.2.3' }),
  faceLandmarker: Object.freeze({
    version: '1',
    bytes: 3758596,
    sha256: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
  }),
  hairSegmenter: Object.freeze({
    version: '1',
    bytes: 781618,
    sha256: '2628cf3ce5f695f604cbea2841e00befcaa3624bf80caf3664bef2656d59bf84',
  }),
  selfieSegmenter: Object.freeze({
    version: '1',
    bytes: 249537,
    sha256: '191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b',
  }),
});

const TASKS_VISION_MODULE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/vision_bundle.mjs';
const TASKS_VISION_WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm';
const FACE_LANDMARKER_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAIR_SEGMENTER_MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/hair_segmenter/float32/1/hair_segmenter.tflite';
const SELFIE_SEGMENTER_MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite';

function reportProgress(onProgress, update) {
  if (typeof onProgress !== 'function') return;
  try {
    onProgress(update);
  } catch {
    // Progress UI must never interrupt image analysis.
  }
}

async function fetchVerifiedModel({ url, sha256, label, onProgress, start = 0, end = 100, maxBytes = 8 * 1024 * 1024, expectedBytes = 0 }) {
  reportProgress(onProgress, {
    stage: 'model-download',
    label: 'Загружаем модель: ' + label,
    percent: start,
  });
  const response = await fetch(url, {
    mode: 'cors',
    credentials: 'omit',
    cache: 'force-cache',
  });
  if (!response.ok) throw new Error('Не удалось загрузить модель ' + label + ': HTTP ' + response.status + '.');

  const expectedLength = Number(response.headers.get('content-length')) || expectedBytes;
  let bytes;
  if (response.body && response.body.getReader) {
    const reader = response.body.getReader();
    const chunks = [];
    let loaded = 0;
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      loaded += result.value.byteLength;
      if (loaded > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('Файл модели ' + label + ' превышает безопасный размер.');
      }
      chunks.push(result.value);
      const fraction = expectedLength > 0 ? Math.min(1, loaded / expectedLength) : 0;
      reportProgress(onProgress, {
        stage: 'model-download',
        label: 'Загружаем модель: ' + label,
        percent: Math.round(start + fraction * (end - start)),
      });
    }
    bytes = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) throw new Error('Файл модели ' + label + ' превышает безопасный размер.');
    bytes = new Uint8Array(buffer);
  }

  if (!globalThis.crypto || !globalThis.crypto.subtle) {
    throw new Error('Браузер не поддерживает проверку целостности модели SHA-256.');
  }
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  const actualHash = Array.from(digest, (value) => value.toString(16).padStart(2, '0')).join('');
  if (actualHash !== sha256) {
    throw new Error('Контрольная сумма модели ' + label + ' не совпала. Модель не будет запущена.');
  }
  reportProgress(onProgress, {
    stage: 'model-verified',
    label: 'Модель проверена: ' + label,
    percent: end,
  });
  return bytes;
}

async function getVisionRuntime(onProgress) {
  if (!visionRuntimePromise) {
    visionRuntimePromise = (async () => {
      reportProgress(onProgress, {
        stage: 'runtime',
        label: 'Загружаем библиотеку MediaPipe 1.2.3',
        percent: 10,
      });
      const { FilesetResolver, FaceLandmarker, ImageSegmenter } = await import(
        /* webpackIgnore: true */ TASKS_VISION_MODULE
      );
      reportProgress(onProgress, {
        stage: 'wasm',
        label: 'Подготавливаем локальный WebAssembly-движок',
        percent: 18,
      });
      const files = await FilesetResolver.forVisionTasks(TASKS_VISION_WASM);
      return { FaceLandmarker, ImageSegmenter, files };
    })().catch((error) => {
      visionRuntimePromise = null;
      throw error;
    });
  } else {
    reportProgress(onProgress, {
      stage: 'runtime-cache',
      label: 'Используем уже загруженную библиотеку анализа',
      percent: 18,
    });
  }
  return visionRuntimePromise;
}

async function getFaceLandmarker(onProgress) {
  if (!faceLandmarkerPromise) {
    faceLandmarkerPromise = (async () => {
      const runtime = await getVisionRuntime(onProgress);
      const modelAssetBuffer = await fetchVerifiedModel({
        url: FACE_LANDMARKER_MODEL,
        sha256: PHOTO_MODEL_MANIFEST.faceLandmarker.sha256,
        label: 'распознавание лица',
        onProgress,
        expectedBytes: PHOTO_MODEL_MANIFEST.faceLandmarker.bytes,
        start: 22,
        end: 44,
      });
      reportProgress(onProgress, {
        stage: 'face-model-init',
        label: 'Инициализируем модель лица',
        percent: 48,
      });
      return runtime.FaceLandmarker.createFromOptions(runtime.files, {
        baseOptions: { modelAssetBuffer, delegate: 'CPU' },
        runningMode: 'IMAGE',
        numFaces: 3,
        minFaceDetectionConfidence: 0.55,
        minFacePresenceConfidence: 0.55,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
      });
    })().catch((error) => {
      faceLandmarkerPromise = null;
      throw error;
    });
  } else {
    reportProgress(onProgress, {
      stage: 'face-model-cache',
      label: 'Модель лица уже готова',
      percent: 48,
    });
  }
  return faceLandmarkerPromise;
}

export function isPhotoAccessoryDeviceConstrained({ hardwareConcurrency = 0, deviceMemory = 0 } = {}) {
  const cores = Number(hardwareConcurrency) || 0;
  const memory = Number(deviceMemory) || 0;

  // deviceMemory is the better signal when available. Safari does not expose it,
  // so fall back to a conservative two-core cutoff instead of excluding every
  // modern iPhone profile that reports four logical cores.
  if (memory > 0) return memory <= 3;
  if (cores > 0) return cores < 4;
  return true;
}

export function isPhotoAccessoryModelDeviceSupported() {
  if (typeof navigator === 'undefined') return false;
  return !isPhotoAccessoryDeviceConstrained({
    hardwareConcurrency: navigator.hardwareConcurrency,
    deviceMemory: navigator.deviceMemory,
  });
}

/**
 * Keep expensive segmentation on capable devices. Safari does not expose
 * deviceMemory, so modern iPhone/iPad profiles with four reported cores are
 * eligible; devices with <=3 GB or unknown/low CPU budgets stay in manual mode.
 */
export function isPhotoSegmentationDeviceConstrained({ hardwareConcurrency = 0, deviceMemory = 0 } = {}) {
  const cores = Number(hardwareConcurrency) || 0;
  const memory = Number(deviceMemory) || 0;
  if (memory > 0) return memory <= 3 || (cores > 0 && cores <= 1);
  if (cores > 0) return cores < 4;
  return true;
}

export function isConstrainedPhotoDevice() {
  if (typeof navigator === 'undefined') return false;
  return isPhotoSegmentationDeviceConstrained({
    hardwareConcurrency: navigator.hardwareConcurrency,
    deviceMemory: navigator.deviceMemory,
  });
}

async function getPhotoSegmenters(onProgress) {
  if (!photoSegmentersPromise) {
    photoSegmentersPromise = (async () => {
      const runtime = await getVisionRuntime(onProgress);
      const hairBuffer = await fetchVerifiedModel({
        url: HAIR_SEGMENTER_MODEL,
        sha256: PHOTO_MODEL_MANIFEST.hairSegmenter.sha256,
        label: 'контур волос',
        onProgress,
        expectedBytes: PHOTO_MODEL_MANIFEST.hairSegmenter.bytes,
        start: 56,
        end: 64,
        maxBytes: 2 * 1024 * 1024,
      });
      const personBuffer = await fetchVerifiedModel({
        url: SELFIE_SEGMENTER_MODEL,
        sha256: PHOTO_MODEL_MANIFEST.selfieSegmenter.sha256,
        label: 'человек и фон',
        onProgress,
        expectedBytes: PHOTO_MODEL_MANIFEST.selfieSegmenter.bytes,
        start: 64,
        end: 70,
        maxBytes: 2 * 1024 * 1024,
      });
      const options = (modelAssetBuffer) => ({
        baseOptions: { modelAssetBuffer, delegate: 'CPU' },
        runningMode: 'IMAGE',
        outputCategoryMask: true,
        outputConfidenceMasks: true,
      });
      let hair = null;
      let person = null;
      try {
        reportProgress(onProgress, {
          stage: 'segmenter-init',
          label: 'Подготавливаем модели волос и фона',
          percent: 72,
        });
        hair = await runtime.ImageSegmenter.createFromOptions(runtime.files, options(hairBuffer));
        person = await runtime.ImageSegmenter.createFromOptions(runtime.files, options(personBuffer));
        return { hair, person };
      } catch (error) {
        if (hair && hair.close) hair.close();
        if (person && person.close) person.close();
        throw error;
      }
    })().catch((error) => {
      photoSegmentersPromise = null;
      throw error;
    });
  } else {
    reportProgress(onProgress, {
      stage: 'segmenter-cache',
      label: 'Модели сегментации уже готовы',
      percent: 72,
    });
  }
  return photoSegmentersPromise;
}

/** Face landmarks are computed on-device; the input image is never uploaded. */
export async function detectPhotoFace(image, { onProgress } = {}) {
  if (typeof window === 'undefined') throw new Error('Распознавание доступно только в браузере.');
  if (!image) throw new Error('Не выбрано изображение.');
  const landmarker = await getFaceLandmarker(onProgress);
  reportProgress(onProgress, {
    stage: 'face-detection',
    label: 'Определяем положение лица и глаз',
    percent: 54,
  });
  const result = landmarker.detect(image);
  const faces = Array.isArray(result.faceLandmarks) ? result.faceLandmarks : [];
  return {
    available: true,
    faceCount: faces.length,
    landmarks: faces.length === 1 ? faces[0] : null,
    blendshapes: result.faceBlendshapes && result.faceBlendshapes[0]
      ? result.faceBlendshapes[0].categories || []
      : [],
    faceTransformMatrix: faces.length === 1 && result.facialTransformationMatrixes
      ? result.facialTransformationMatrixes[0] || null
      : null,
  };
}

/**
 * Infer the SelfieSegmenter binary mask polarity from known image regions.
 * Some MediaPipe builds expose only the "selfie" label and return 0/255 bytes
 * rather than 0/1 category IDs. A facial landmark identifies foreground while
 * the four outer corners provide background samples. This avoids assuming that
 * metadata label indices equal byte values in the returned category mask.
 */
export function inferPhotoSegmentationMaskCategories({ data, width, height, landmarks = null } = {}) {
  if (!ArrayBuffer.isView(data) || !Number.isInteger(width) || !Number.isInteger(height)
    || width < 3 || height < 3 || data.length < width * height) {
    throw new Error('Карта сегментации не подходит для определения классов.');
  }

  const modeAt = (x, y) => {
    const centerX = Math.max(0, Math.min(width - 1, Math.round(x * (width - 1))));
    const centerY = Math.max(0, Math.min(height - 1, Math.round(y * (height - 1))));
    const radiusX = Math.max(1, Math.round(width * 0.012));
    const radiusY = Math.max(1, Math.round(height * 0.012));
    const counts = new Map();
    for (let yy = Math.max(0, centerY - radiusY); yy <= Math.min(height - 1, centerY + radiusY); yy += 1) {
      for (let xx = Math.max(0, centerX - radiusX); xx <= Math.min(width - 1, centerX + radiusX); xx += 1) {
        const value = Number(data[yy * width + xx]);
        counts.set(value, (counts.get(value) || 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  };

  const nose = Array.isArray(landmarks) && landmarks[1]
    && Number.isFinite(landmarks[1].x) && Number.isFinite(landmarks[1].y)
    ? landmarks[1]
    : { x: 0.5, y: 0.5 };
  const foregroundCategory = modeAt(nose.x, nose.y);
  const cornerSamples = [
    modeAt(0.025, 0.025),
    modeAt(0.975, 0.025),
    modeAt(0.025, 0.975),
    modeAt(0.975, 0.975),
  ].filter(value => value !== null);
  const counts = new Map();
  for (const value of cornerSamples) counts.set(value, (counts.get(value) || 0) + 1);
  const backgroundCategory = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

  if (foregroundCategory === null || backgroundCategory === undefined || foregroundCategory === backgroundCategory) {
    throw new Error('Не удалось уверенно отличить человека от фона по карте сегментации.');
  }
  return { foregroundCategory, backgroundCategory, source: 'face-landmark-and-corner-samples' };
}

export function resolvePhotoSegmentationCategoryIndex(labels, expected, fallback) {
  const normalized = (Array.isArray(labels) ? labels : []).map(value => String(value || '').trim().toLowerCase());
  if (!normalized.length) return fallback;

  // MediaPipe SelfieSegmenter exposes ["selfie"] in metadata, while its
  // documented category mask still uses 0=background and 1=person.
  if (expected === 'person' && normalized.length === 1 && normalized[0] === 'selfie') return 1;
  if (expected === 'background' && normalized.length === 1 && normalized[0] === 'selfie') return 0;

  const index = normalized.findIndex(value => value === expected || value.includes(expected));
  if (index >= 0) return index;
  throw new Error('Модель сегментации не содержит ожидаемую категорию: ' + expected + '.');
}

function copyCategoryMask(segmenter, image, { foregroundLabel, foregroundFallback = 1, backgroundLabel = 'background', backgroundFallback = 0, landmarks = null, inferFromFace = false } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const onResult = (result) => {
      if (settled) {
        if (result && result.close) result.close();
        return;
      }
      settled = true;
      try {
        const mask = result && result.categoryMask;
        if (!mask || !mask.width || !mask.height) {
          throw new Error('Модель сегментации не вернула карту категорий.');
        }
        const labels = typeof segmenter.getLabels === 'function' ? segmenter.getLabels() : [];
        const data = new Uint8Array(mask.getAsUint8Array());
        const inferredCategories = inferFromFace && labels.length === 1 && String(labels[0]).toLowerCase() === 'selfie'
          ? inferPhotoSegmentationMaskCategories({ data, width: mask.width, height: mask.height, landmarks })
          : null;
        const foregroundCategory = inferredCategories?.foregroundCategory
          ?? resolvePhotoSegmentationCategoryIndex(labels, foregroundLabel, foregroundFallback);
        const backgroundCategory = inferredCategories?.backgroundCategory
          ?? resolvePhotoSegmentationCategoryIndex(labels, backgroundLabel, backgroundFallback);
        const confidenceMasks = Array.isArray(result.confidenceMasks) ? result.confidenceMasks : [];
        const confidenceFor = (categoryIndex) => confidenceMasks[categoryIndex]
          && typeof confidenceMasks[categoryIndex].getAsFloat32Array === 'function'
          ? new Float32Array(confidenceMasks[categoryIndex].getAsFloat32Array())
          : null;
        const singleSelfieConfidence = labels.length === 1 && String(labels[0]).toLowerCase() === 'selfie'
          && confidenceMasks.length === 1
          ? confidenceFor(0)
          : null;
        const foregroundConfidenceData = singleSelfieConfidence || confidenceFor(foregroundCategory);
        const backgroundConfidenceData = singleSelfieConfidence
          ? Float32Array.from(singleSelfieConfidence, value => 1 - value)
          : confidenceFor(backgroundCategory);
        resolve({
          width: mask.width,
          height: mask.height,
          data,
          foregroundCategory,
          backgroundCategory,
          foregroundConfidenceData,
          backgroundConfidenceData,
          confidenceData: foregroundConfidenceData,
          labels,
          confidenceMaskCount: confidenceMasks.length,
          categorySource: inferredCategories?.source || 'model-labels',
        });
      } catch (error) {
        reject(error);
      } finally {
        if (result && result.close) result.close();
      }
    };
    try {
      const returned = segmenter.segment(image, onResult);
      if (!settled && returned && returned.categoryMask) onResult(returned);
    } catch (error) {
      if (!settled) {
        settled = true;
        reject(error);
      }
    }
  });
}

/** Run local hair and person/background segmentation sequentially to reduce peak memory. */
export async function analyzePhotoSegmentation(image, landmarks = null, { onProgress, skip = false } = {}) {
  if (typeof window === 'undefined') throw new Error('Сегментация доступна только в браузере.');
  if (!image) throw new Error('Не выбрано изображение.');
  if (skip) return { available: false, reason: 'constrained-device' };

  const { hair, person } = await getPhotoSegmenters(onProgress);
  reportProgress(onProgress, {
    stage: 'hair-segmentation',
    label: 'Проверяем контур волос',
    percent: 78,
  });
  const hairMask = await copyCategoryMask(hair, image, { foregroundLabel: 'hair', foregroundFallback: 1 });
  reportProgress(onProgress, {
    stage: 'background-segmentation',
    label: 'Проверяем фон и тени',
    percent: 86,
  });
  const personMask = await copyCategoryMask(person, image, { foregroundLabel: 'person', foregroundFallback: 1, landmarks, inferFromFace: true });

  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  if (!sourceWidth || !sourceHeight) throw new Error('Не удалось определить размеры изображения.');

  const scale = Math.min(1, 320 / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(2, Math.round(sourceWidth * scale));
  const height = Math.max(2, Math.round(sourceHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
  if (!context) throw new Error('Браузер не поддерживает анализ сегментации.');
  context.drawImage(image, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;

  return evaluatePhotoSegmentationMasks({
    hairMask,
    personMask,
    landmarks,
    pixelData: pixels,
    pixelWidth: width,
    pixelHeight: height,
  });
}
