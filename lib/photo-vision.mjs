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
