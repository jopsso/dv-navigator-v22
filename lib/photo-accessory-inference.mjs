export const PHOTO_ACCESSORY_MODEL_MANIFEST = Object.freeze({
  name: 'FaceAttribNet (separately published BSD-3-Clause ONNX export)',
  version: 'weights-6b10bc8',
  bytes: 43_296_036,
  sha256: '1bf7c6453bec2fb28e0830f3a76dceb9ffd020124f87b28da5355940a7bc6e48',
  license: 'BSD-3-Clause',
  input: Object.freeze({ width: 128, height: 128, channels: 3, layout: 'NCHW', colorSpace: 'RGB', tensorType: 'float32', range: '0..1' }),
  outputAttributes: Object.freeze(['left_eye_open', 'right_eye_open', 'eyeglasses', 'mask', 'sunglasses']),
  runtime: 'onnxruntime-web@1.31.1',
  calibrated: false,
});

const FACE_OVAL_INDICES = Object.freeze([
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
  397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
  172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
]);

let worker = null;
let requestSequence = 0;
const pending = new Map();

function notify(onProgress, update) {
  if (typeof onProgress !== 'function') return;
  try { onProgress(update); } catch { /* progress UI must not interrupt analysis */ }
}

function makeCanvas(width, height) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  throw new Error('Canvas image preprocessing is not available in this browser.');
}

function resizeArea(source, sourceWidth, sourceHeight, targetWidth, targetHeight) {
  const target = new Uint8ClampedArray(targetWidth * targetHeight * 4);
  for (let targetY = 0; targetY < targetHeight; targetY += 1) {
    const sourceTop = targetY * sourceHeight / targetHeight;
    const sourceBottom = (targetY + 1) * sourceHeight / targetHeight;
    const firstY = Math.floor(sourceTop);
    const lastY = Math.min(sourceHeight - 1, Math.ceil(sourceBottom) - 1);
    for (let targetX = 0; targetX < targetWidth; targetX += 1) {
      const sourceLeft = targetX * sourceWidth / targetWidth;
      const sourceRight = (targetX + 1) * sourceWidth / targetWidth;
      const firstX = Math.floor(sourceLeft);
      const lastX = Math.min(sourceWidth - 1, Math.ceil(sourceRight) - 1);
      let red = 0, green = 0, blue = 0, total = 0;
      for (let sourceY = firstY; sourceY <= lastY; sourceY += 1) {
        const weightY = Math.min(sourceY + 1, sourceBottom) - Math.max(sourceY, sourceTop);
        for (let sourceX = firstX; sourceX <= lastX; sourceX += 1) {
          const weightX = Math.min(sourceX + 1, sourceRight) - Math.max(sourceX, sourceLeft);
          const weight = weightX * weightY;
          const sourceOffset = (sourceY * sourceWidth + sourceX) * 4;
          red += source[sourceOffset] * weight;
          green += source[sourceOffset + 1] * weight;
          blue += source[sourceOffset + 2] * weight;
          total += weight;
        }
      }
      const targetOffset = (targetY * targetWidth + targetX) * 4;
      target[targetOffset] = total ? Math.round(red / total) : 0;
      target[targetOffset + 1] = total ? Math.round(green / total) : 0;
      target[targetOffset + 2] = total ? Math.round(blue / total) : 0;
      target[targetOffset + 3] = 255;
    }
  }
  return target;
}

function resizeLinear(source, sourceWidth, sourceHeight, targetWidth, targetHeight) {
  const target = new Uint8ClampedArray(targetWidth * targetHeight * 4);
  for (let targetY = 0; targetY < targetHeight; targetY += 1) {
    const rawY = (targetY + 0.5) * sourceHeight / targetHeight - 0.5;
    const sourceY = Math.max(0, Math.min(sourceHeight - 1, rawY));
    const y0 = Math.floor(sourceY);
    const y1 = Math.min(sourceHeight - 1, y0 + 1);
    const wy = sourceY - y0;
    for (let targetX = 0; targetX < targetWidth; targetX += 1) {
      const rawX = (targetX + 0.5) * sourceWidth / targetWidth - 0.5;
      const sourceX = Math.max(0, Math.min(sourceWidth - 1, rawX));
      const x0 = Math.floor(sourceX);
      const x1 = Math.min(sourceWidth - 1, x0 + 1);
      const wx = sourceX - x0;
      const targetOffset = (targetY * targetWidth + targetX) * 4;
      const offsets = [
        (y0 * sourceWidth + x0) * 4,
        (y0 * sourceWidth + x1) * 4,
        (y1 * sourceWidth + x0) * 4,
        (y1 * sourceWidth + x1) * 4,
      ];
      for (let channel = 0; channel < 3; channel += 1) {
        const top = source[offsets[0] + channel] * (1 - wx) + source[offsets[1] + channel] * wx;
        const bottom = source[offsets[2] + channel] * (1 - wx) + source[offsets[3] + channel] * wx;
        target[targetOffset + channel] = Math.round(top * (1 - wy) + bottom * wy);
      }
      target[targetOffset + 3] = 255;
    }
  }
  return target;
}

export function prepareFaceAttribNetTensor(image, landmarks) {
  const width = image && (image.naturalWidth || image.videoWidth || image.width) || 0;
  const height = image && (image.naturalHeight || image.videoHeight || image.height) || 0;
  if (!width || !height || !Array.isArray(landmarks) || landmarks.length < 455) {
    throw new Error('Face landmarks are unavailable for accessory analysis.');
  }
  const points = FACE_OVAL_INDICES.map(index => landmarks[index]);
  if (points.filter(point => point && Number.isFinite(point.x) && Number.isFinite(point.y)
    && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1).length < 24) {
    throw new Error('Face oval landmarks are not reliable enough for accessory analysis.');
  }
  const validPoints = points.filter(point => point && Number.isFinite(point.x) && Number.isFinite(point.y)
    && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1);
  const left = Math.max(0, Math.round(Math.min(...validPoints.map(point => point.x)) * width));
  const top = Math.max(0, Math.round(Math.min(...validPoints.map(point => point.y)) * height));
  const right = Math.min(width, Math.round(Math.max(...validPoints.map(point => point.x)) * width));
  const bottom = Math.min(height, Math.round(Math.max(...validPoints.map(point => point.y)) * height));
  const cropWidth = right - left;
  const cropHeight = bottom - top;
  if (cropWidth < 24 || cropHeight < 24) throw new Error('Face region is too small for accessory analysis.');

  const sourceCanvas = makeCanvas(cropWidth, cropHeight);
  const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
  if (!sourceContext) throw new Error('Canvas pixel access is unavailable.');
  sourceContext.drawImage(image, left, top, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
  const sourcePixels = sourceContext.getImageData(0, 0, cropWidth, cropHeight).data;

  const scale = Math.min(128 / cropHeight, 128 / cropWidth);
  let resizedHeight = Math.floor(cropHeight * scale);
  let resizedWidth = Math.floor(cropWidth * scale);
  if (128 / cropHeight < 128 / cropWidth) resizedHeight = 128;
  else resizedWidth = 128;
  resizedHeight = Math.max(1, Math.min(128, resizedHeight));
  resizedWidth = Math.max(1, Math.min(128, resizedWidth));
  const resized = scale < 1
    ? resizeArea(sourcePixels, cropWidth, cropHeight, resizedWidth, resizedHeight)
    : resizeLinear(sourcePixels, cropWidth, cropHeight, resizedWidth, resizedHeight);

  const tensor = new Float32Array(3 * 128 * 128);
  const planeSize = 128 * 128;
  const targetLeft = Math.floor((128 - resizedWidth) / 2);
  const targetTop = Math.floor((128 - resizedHeight) / 2);
  for (let y = 0; y < resizedHeight; y += 1) {
    for (let x = 0; x < resizedWidth; x += 1) {
      const sourceOffset = (y * resizedWidth + x) * 4;
      const targetOffset = (targetTop + y) * 128 + targetLeft + x;
      tensor[targetOffset] = resized[sourceOffset] / 255;
      tensor[planeSize + targetOffset] = resized[sourceOffset + 1] / 255;
      tensor[planeSize * 2 + targetOffset] = resized[sourceOffset + 2] / 255;
    }
  }
  return tensor;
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
    const reset = message => {
      const error = new Error(message);
      for (const entry of pending.values()) {
        clearTimeout(entry.timeout);
        entry.reject(error);
      }
      pending.clear();
      worker?.terminate();
      worker = null;
    };
    worker.addEventListener('error', event => reset(event.message || 'Accessory analysis worker failed.'));
    worker.addEventListener('messageerror', () => reset('Accessory analysis worker returned an unreadable response.'));
  }
  return worker;
}

function stopWorker() {
  worker?.terminate();
  worker = null;
  for (const entry of pending.values()) {
    clearTimeout(entry.timeout);
    entry.reject(new Error('Accessory inference worker was stopped.'));
  }
  pending.clear();
}

/**
 * Local-only FaceAttribNet diagnostic. Its five independent scores are not
 * calibrated against DV portraits and never decide eligibility or export readiness.
 */
export async function analyzePhotoAccessories(image, landmarks, { onProgress } = {}) {
  let requestId = 0;
  try {
    notify(onProgress, {
      stage: 'accessory-model',
      label: 'Локально проверяем дополнительные признаки лица',
      percent: 92,
    });
    const tensorData = prepareFaceAttribNetTensor(image, landmarks);
    requestId = ++requestSequence;
    const currentWorker = getWorker();
    const resultPromise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        pending.delete(requestId);
        stopWorker();
        reject(new Error('Accessory inference timed out.'));
      }, 45_000);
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
      inferenceMs: result.inferenceMs,
      calibrated: false,
      preprocessing: '128x128-rgb-center-letterbox',
    };
  } catch (error) {
    return {
      available: false,
      reason: error && error.message ? error.message : 'accessory-model-unavailable',
      calibrated: false,
    };
  }
}
