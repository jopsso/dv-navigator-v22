import { evaluatePhotoSegmentationMasks } from './photo-checker.mjs';

let faceLandmarkerPromise;
let faceLandmarkerMode = 'IMAGE';

const TASKS_VISION_MODULE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/vision_bundle.mjs';
const TASKS_VISION_WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm';
const FACE_LANDMARKER_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

async function getFaceLandmarker() {
  if (!faceLandmarkerPromise) {
    faceLandmarkerPromise = (async () => {
      const { FilesetResolver, FaceLandmarker } = await import(
        /* webpackIgnore: true */ TASKS_VISION_MODULE
      );
      const files = await FilesetResolver.forVisionTasks(TASKS_VISION_WASM);
      return FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: FACE_LANDMARKER_MODEL, delegate: 'CPU' },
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
  }
  return faceLandmarkerPromise;
}

/** Face landmarks are computed on-device; the input image is never uploaded. */
export async function detectPhotoFace(image) {
  if (typeof window === 'undefined') throw new Error('Распознавание доступно только в браузере.');
  if (!image) throw new Error('Не выбрано изображение.');
  const landmarker = await getFaceLandmarker();
  if (faceLandmarkerMode !== 'IMAGE') {
    await landmarker.setOptions({ runningMode: 'IMAGE' });
    faceLandmarkerMode = 'IMAGE';
  }
  const result = landmarker.detect(image);
  const faces = Array.isArray(result.faceLandmarks) ? result.faceLandmarks : [];
  return {
    available: true,
    faceCount: faces.length,
    landmarks: faces.length === 1 ? faces[0] : null,
    blendshapes: result.faceBlendshapes?.[0]?.categories || [],
    faceTransformMatrix: faces.length === 1 ? result.facialTransformationMatrixes?.[0] || null : null,
  };
}

/** Prepare the local detector once, then analyze successive camera frames. */
export async function createPhotoVideoDetector() {
  if (typeof window === 'undefined') throw new Error('Камера доступна только в браузере.');
  const landmarker = await getFaceLandmarker();
  if (faceLandmarkerMode !== 'VIDEO') {
    await landmarker.setOptions({ runningMode: 'VIDEO' });
    faceLandmarkerMode = 'VIDEO';
  }
  let lastTimestamp = -1;
  return { detect(videoFrame, timestamp) {
    if (!videoFrame || videoFrame.readyState < 2) throw new Error('Видеопоток ещё не готов.');
    const nextTimestamp = Math.max(Math.floor(Number(timestamp) || 0), lastTimestamp + 1);
    lastTimestamp = nextTimestamp;
    return landmarker.detectForVideo(videoFrame, nextTimestamp);
  } };
}


let photoSegmentersPromise;

const HAIR_SEGMENTER_MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/hair_segmenter/float32/latest/hair_segmenter.tflite';
const SELFIE_SEGMENTER_MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

/** Load small, on-device models for hair and person/background segmentation. */
async function getPhotoSegmenters() {
  if (!photoSegmentersPromise) {
    photoSegmentersPromise = (async () => {
      const { FilesetResolver, ImageSegmenter } = await import(
        /* webpackIgnore: true */ TASKS_VISION_MODULE
      );
      const files = await FilesetResolver.forVisionTasks(TASKS_VISION_WASM);
      const options = (modelAssetPath) => ({
        baseOptions: { modelAssetPath, delegate: 'CPU' },
        runningMode: 'IMAGE',
        outputCategoryMask: true,
        outputConfidenceMasks: false,
      });
      const [hair, person] = await Promise.all([
        ImageSegmenter.createFromOptions(files, options(HAIR_SEGMENTER_MODEL)),
        ImageSegmenter.createFromOptions(files, options(SELFIE_SEGMENTER_MODEL)),
      ]);
      return { hair, person };
    })().catch((error) => {
      photoSegmentersPromise = null;
      throw error;
    });
  }
  return photoSegmentersPromise;
}

function copyCategoryMask(segmenter, image) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const onResult = (result) => {
      if (settled) {
        result?.close?.();
        return;
      }
      settled = true;
      try {
        const mask = result?.categoryMask;
        if (!mask || !mask.width || !mask.height) {
          throw new Error('Модель сегментации не вернула карту категорий.');
        }
        resolve({
          width: mask.width,
          height: mask.height,
          data: new Uint8Array(mask.getAsUint8Array()),
        });
      } catch (error) {
        reject(error);
      } finally {
        result?.close?.();
      }
    };
    try {
      const returned = segmenter.segment(image, onResult);
      if (!settled && returned?.categoryMask) onResult(returned);
    } catch (error) {
      if (!settled) {
        settled = true;
        reject(error);
      }
    }
  });
}

/** Run hair and person/background segmentation locally, then discard the masks. */
export async function analyzePhotoSegmentation(image, landmarks = null) {
  if (typeof window === 'undefined') throw new Error('Сегментация доступна только в браузере.');
  if (!image) throw new Error('Не выбрано изображение.');
  const { hair, person } = await getPhotoSegmenters();
  const [hairMask, personMask] = await Promise.all([
    copyCategoryMask(hair, image),
    copyCategoryMask(person, image),
  ]);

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

