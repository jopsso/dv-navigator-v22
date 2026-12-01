export const PHOTO_ACCESSORY_MODEL_MANIFEST = Object.freeze({
  name: 'Qualcomm FaceAttribNet',
  version: '0.67.0-w8a8',
  input: Object.freeze({ width: 128, height: 128, channels: 3, layout: 'NCHW', colorSpace: 'RGB', tensorType: 'uint8', range: '0..255' }),
  outputAttributes: Object.freeze(['left_eye_open', 'right_eye_open', 'eyeglasses', 'mask', 'sunglasses']),
  bytes: 211871,
  sha256: '438a3692c4cb1a5756053bc5d6991f56a7038a081d780b853faf8b069fa1392f',
  runtime: 'onnxruntime-web@1.31.1',
  calibrated: false,
});

let worker = null;
let requestSequence = 0;
const pending = new Map();

function notify(onProgress, update) {
  if (typeof onProgress !== 'function') return;
  try { onProgress(update); } catch { /* progress UI must not interrupt analysis */ }
}

function getWorker() {
  if (typeof Worker === 'undefined') throw new Error('Web Workers are not available.');
  if (!worker) {
    worker = new Worker('/photo-accessory-inference-worker.js', {
      type: 'module',
      name: 'dv-photo-accessory-analysis',
    });
    worker.addEventListener('message', event => {
      const message = event.data || {};
      const entry = pending.get(message.requestId);
      if (!entry) return;
      pending.delete(message.requestId);
      clearTimeout(entry.timeout);
      entry.resolve(message);
    });
    worker.addEventListener('error', event => {
      const error = new Error(event.message || 'Accessory analysis worker failed.');
      for (const entry of pending.values()) {
        clearTimeout(entry.timeout);
        entry.reject(error);
      }
      pending.clear();
      worker?.terminate();
      worker = null;
    });
    worker.addEventListener('messageerror', () => {
      for (const entry of pending.values()) {
        clearTimeout(entry.timeout);
        entry.reject(new Error('Accessory analysis worker returned an unreadable response.'));
      }
      pending.clear();
      worker?.terminate();
      worker = null;
    });
  }
  return worker;
}

function buildFaceAttributeTensor(image, landmarks) {
  const width = image && (image.naturalWidth || image.videoWidth || image.width) || 0;
  const height = image && (image.naturalHeight || image.videoHeight || image.height) || 0;
  const required = [10, 152, 234, 454];
  if (!width || !height || !Array.isArray(landmarks) || landmarks.length < 455) {
    throw new Error('Face landmarks are unavailable for accessory analysis.');
  }
  const points = required.map(index => landmarks[index]);
  if (!points.every(point => point && Number.isFinite(point.x) && Number.isFinite(point.y)
    && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)) {
    throw new Error('Face bounds are not reliable enough for accessory analysis.');
  }

  const faceLeft = Math.min(points[2].x, points[3].x) * width;
  const faceRight = Math.max(points[2].x, points[3].x) * width;
  const faceTop = Math.min(points[0].y, points[1].y) * height;
  const faceBottom = Math.max(points[0].y, points[1].y) * height;
  const faceWidth = faceRight - faceLeft;
  const faceHeight = faceBottom - faceTop;
  if (faceWidth < 24 || faceHeight < 24) throw new Error('Face region is too small for accessory analysis.');

  const left = Math.max(0, faceLeft - faceWidth * 0.1);
  const right = Math.min(width, faceRight + faceWidth * 0.1);
  const top = Math.max(0, faceTop - faceHeight * 0.06);
  const bottom = Math.min(height, faceBottom + faceHeight * 0.06);
  const cropWidth = right - left;
  const cropHeight = bottom - top;
  if (cropWidth <= 0 || cropHeight <= 0) throw new Error('Face crop is invalid.');

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
  if (!context) throw new Error('Canvas pixel access is unavailable.');
  context.fillStyle = '#000';
  context.fillRect(0, 0, 128, 128);
  const scale = Math.min(128 / cropWidth, 128 / cropHeight);
  const targetWidth = Math.max(1, Math.round(cropWidth * scale));
  const targetHeight = Math.max(1, Math.round(cropHeight * scale));
  const targetLeft = Math.floor((128 - targetWidth) / 2);
  const targetTop = Math.floor((128 - targetHeight) / 2);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, left, top, cropWidth, cropHeight, targetLeft, targetTop, targetWidth, targetHeight);

  const pixels = context.getImageData(0, 0, 128, 128).data;
  const tensor = new Uint8Array(3 * 128 * 128);
  const planeSize = 128 * 128;
  for (let index = 0; index < planeSize; index += 1) {
    const source = index * 4;
    tensor[index] = pixels[source];
    tensor[planeSize + index] = pixels[source + 1];
    tensor[planeSize * 2 + index] = pixels[source + 2];
  }
  return tensor;
}

/**
 * Experimental local-only attribute model. Probabilities are shown for human
 * review; they are not calibrated against a DV-photo dataset and never decide
 * eligibility or export readiness.
 */
export async function analyzePhotoAccessories(image, landmarks, { onProgress } = {}) {
  try {
    notify(onProgress, {
      stage: 'accessory-model',
      label: 'Локально проверяем дополнительные признаки лица',
      percent: 90,
    });
    const tensorData = buildFaceAttributeTensor(image, landmarks);
    const requestId = ++requestSequence;
    const currentWorker = getWorker();
    const resultPromise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        pending.delete(requestId);
        reject(new Error('Accessory inference timed out.'));
      }, 30_000);
      pending.set(requestId, { resolve, reject, timeout });
    });
    currentWorker.postMessage({
      type: 'analyze',
      requestId,
      tensorData,
      tensorShape: [1, 3, 128, 128],
    }, [tensorData.buffer]);
    const result = await resultPromise;
    if (!result.available || !result.attributes) {
      return { available: false, reason: result.reason || 'accessory-model-unavailable', calibrated: false };
    }
    return {
      available: true,
      source: result.source,
      attributes: result.attributes,
      calibrated: false,
      inferenceMode: 'browser-worker-wasm-cpu',
    };
  } catch (error) {
    return {
      available: false,
      reason: error && error.message ? error.message : 'accessory-model-unavailable',
      calibrated: false,
    };
  }
}
