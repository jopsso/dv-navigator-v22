import { createHash } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { evaluatePhotoSegmentationMasks, evaluatePhotoVisual } from '../lib/photo-checker.mjs';

const OFFICIAL_EXAMPLES_URL = 'https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/photo-examples/_jcr_content/tsg-rwd-content-page-parsysxxx/image.img.jpg/1595428938234.jpg';
const VISION_MODULE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/vision_bundle.mjs';
const VISION_WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm';
const MODEL_ASSETS = {
  face: {
    url: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
    bytes: 3758596,
    sha256: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
  },
  hair: {
    url: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/hair_segmenter/float32/1/hair_segmenter.tflite',
    bytes: 781618,
    sha256: '2628cf3ce5f695f604cbea2841e00befcaa3624bf80caf3664bef2656d59bf84',
  },
  person: {
    url: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite',
    bytes: 249537,
    sha256: '191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b',
  },
};

function decodeBytes(value) {
  return Uint8Array.from(Buffer.from(value, 'base64'));
}

function decodeFloat32(value) {
  const bytes = decodeBytes(value);
  if (bytes.byteLength % Float32Array.BYTES_PER_ELEMENT !== 0) {
    throw new Error('Official sample confidence mask has an invalid byte length.');
  }
  const aligned = bytes.slice();
  return new Float32Array(aligned.buffer, aligned.byteOffset, aligned.byteLength / 4);
}

test('State Department acceptable examples do not trigger a false white-background warning', async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium', 'Run the official-image model check once in Chromium to avoid duplicate downloads.');
  test.setTimeout(180_000);

  const response = await fetch(OFFICIAL_EXAMPLES_URL, {
    headers: {
      'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36',
      'accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
      'referer': 'https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/photo-examples.html',
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error('Official State Department photo examples returned HTTP ' + response.status + ' ' + response.statusText + '.');
  }
  expect(response.headers.get('content-type') || '').toMatch(/image\/jpeg/i);
  const imageBytes = Buffer.from(await response.arrayBuffer());
  expect(imageBytes.length).toBeGreaterThan(4_000);
  expect(imageBytes.length).toBeLessThan(2_000_000);
  const imageSha256 = createHash('sha256').update(imageBytes).digest('hex');

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const rawResults = await page.evaluate(async ({ imageDataUrl, models, visionModule, visionWasm }) => {
    const responseBytes = async (url, expectedBytes, expectedSha256) => {
      const response = await fetch(url, { mode: 'cors', credentials: 'omit', cache: 'force-cache' });
      if (!response.ok) throw new Error('Model fetch failed: HTTP ' + response.status + ' (' + url + ').');
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength !== expectedBytes) throw new Error('Pinned MediaPipe model byte count mismatch.');
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      const actual = Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
      if (actual !== expectedSha256) throw new Error('Pinned MediaPipe model SHA-256 mismatch.');
      return bytes;
    };
    const encodeBase64 = typed => {
      const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
      let binary = '';
      for (let offset = 0; offset < bytes.length; offset += 0x4000) {
        binary += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.length, offset + 0x4000)));
      }
      return btoa(binary);
    };
    const labelIndex = (labels, term, fallback) => {
      const match = labels.findIndex(value => String(value || '').toLowerCase().includes(term));
      return match >= 0 ? match : fallback;
    };
    const segment = (segmenter, image) => new Promise((resolve, reject) => {
      let settled = false;
      const finish = result => {
        if (settled) {
          if (result?.close) result.close();
          return;
        }
        settled = true;
        if (!result?.categoryMask) {
          reject(new Error('MediaPipe did not return a category mask.'));
          return;
        }
        resolve(result);
      };
      try {
        const returned = segmenter.segment(image, finish);
        if (returned && typeof returned.then === 'function') {
          returned.then(finish, reject);
        } else if (returned?.categoryMask) {
          finish(returned);
        }
      } catch (error) {
        reject(error);
      }
    });
    const image = new Image();
    image.src = imageDataUrl;
    await image.decode();
    if (image.naturalWidth !== 569 || image.naturalHeight !== 142) {
      throw new Error('The official photo-example composite dimensions changed: ' + image.naturalWidth + 'x' + image.naturalHeight);
    }

    const { FilesetResolver, FaceLandmarker, ImageSegmenter } = await import(visionModule);
    const files = await FilesetResolver.forVisionTasks(visionWasm);
    const [faceBytes, hairBytes, personBytes] = await Promise.all([
      responseBytes(models.face.url, models.face.bytes, models.face.sha256),
      responseBytes(models.hair.url, models.hair.bytes, models.hair.sha256),
      responseBytes(models.person.url, models.person.bytes, models.person.sha256),
    ]);
    const faceLandmarker = await FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetBuffer: faceBytes, delegate: 'CPU' },
      runningMode: 'IMAGE',
      numFaces: 1,
      minFaceDetectionConfidence: 0.55,
      minFacePresenceConfidence: 0.55,
    });
    const segmenterOptions = bytes => ({
      baseOptions: { modelAssetBuffer: bytes, delegate: 'CPU' },
      runningMode: 'IMAGE',
      outputCategoryMask: true,
      outputConfidenceMasks: true,
    });
    const hairSegmenter = await ImageSegmenter.createFromOptions(files, segmenterOptions(hairBytes));
    const personSegmenter = await ImageSegmenter.createFromOptions(files, segmenterOptions(personBytes));
    const hairLabels = typeof hairSegmenter.getLabels === 'function' ? hairSegmenter.getLabels() : [];
    const personLabels = typeof personSegmenter.getLabels === 'function' ? personSegmenter.getLabels() : [];
    const hairCategory = labelIndex(hairLabels, 'hair', 1);
    const personCategory = labelIndex(personLabels, 'person', 1);
    const backgroundCategory = labelIndex(personLabels, 'background', 0);

    const results = [];
    for (let index = 0; index < 4; index += 1) {
      const crop = document.createElement('canvas');
      crop.width = 512;
      crop.height = 512;
      const cropContext = crop.getContext('2d', { willReadFrequently: true });
      if (!cropContext) throw new Error('Canvas is unavailable for official examples.');
      const sliceX = image.naturalWidth * index / 4;
      const sliceWidth = image.naturalWidth / 4;
      cropContext.drawImage(image, sliceX, 0, sliceWidth, image.naturalHeight, 0, 0, 512, 512);

      const faceResult = faceLandmarker.detect(crop);
      const landmarks = Array.isArray(faceResult.faceLandmarks) && faceResult.faceLandmarks.length === 1
        ? faceResult.faceLandmarks[0].map(point => ({ x: point.x, y: point.y, z: point.z || 0 }))
        : null;
      const [hairResult, personResult] = await Promise.all([
        segment(hairSegmenter, crop),
        segment(personSegmenter, crop),
      ]);
      const hairMask = hairResult.categoryMask;
      const personMask = personResult.categoryMask;
      const hairConfidence = Array.isArray(hairResult.confidenceMasks) ? hairResult.confidenceMasks[hairCategory] : null;
      const personConfidence = Array.isArray(personResult.confidenceMasks) ? personResult.confidenceMasks[personCategory] : null;
      const backgroundConfidence = Array.isArray(personResult.confidenceMasks) ? personResult.confidenceMasks[backgroundCategory] : null;

      const pixelsCanvas = document.createElement('canvas');
      pixelsCanvas.width = 160;
      pixelsCanvas.height = 160;
      const pixelsContext = pixelsCanvas.getContext('2d', { willReadFrequently: true });
      if (!pixelsContext) throw new Error('Canvas pixel access is unavailable.');
      pixelsContext.drawImage(crop, 0, 0, 160, 160);
      const pixels = pixelsContext.getImageData(0, 0, 160, 160).data;

      results.push({
        example: index + 1,
        faceCount: faceResult.faceLandmarks?.length || 0,
        landmarks,
        hairMask: {
          width: hairMask.width,
          height: hairMask.height,
          foregroundCategory: hairCategory,
          data: encodeBase64(hairMask.getAsUint8Array()),
          confidenceData: hairConfidence?.getAsFloat32Array ? encodeBase64(hairConfidence.getAsFloat32Array()) : null,
        },
        personMask: {
          width: personMask.width,
          height: personMask.height,
          foregroundCategory: personCategory,
          backgroundCategory,
          data: encodeBase64(personMask.getAsUint8Array()),
          foregroundConfidenceData: personConfidence?.getAsFloat32Array ? encodeBase64(personConfidence.getAsFloat32Array()) : null,
          backgroundConfidenceData: backgroundConfidence?.getAsFloat32Array ? encodeBase64(backgroundConfidence.getAsFloat32Array()) : null,
        },
        pixelData: encodeBase64(pixels),
        pixelWidth: 160,
        pixelHeight: 160,
        modelLabels: { hair: hairLabels, person: personLabels },
      });
      hairResult.close?.();
      personResult.close?.();
    }

    faceLandmarker.close?.();
    hairSegmenter.close?.();
    personSegmenter.close?.();
    return { image: { width: image.naturalWidth, height: image.naturalHeight }, modelLabels: { hair: hairLabels, person: personLabels }, results };
  }, {
    imageDataUrl: 'data:image/jpeg;base64,' + imageBytes.toString('base64'),
    models: MODEL_ASSETS,
    visionModule: VISION_MODULE,
    visionWasm: VISION_WASM,
  });

  const evaluated = rawResults.results.map(sample => {
    const segmentation = evaluatePhotoSegmentationMasks({
      hairMask: {
        width: sample.hairMask.width,
        height: sample.hairMask.height,
        foregroundCategory: sample.hairMask.foregroundCategory,
        data: decodeBytes(sample.hairMask.data),
        confidenceData: sample.hairMask.confidenceData ? decodeFloat32(sample.hairMask.confidenceData) : null,
      },
      personMask: {
        width: sample.personMask.width,
        height: sample.personMask.height,
        foregroundCategory: sample.personMask.foregroundCategory,
        backgroundCategory: sample.personMask.backgroundCategory,
        data: decodeBytes(sample.personMask.data),
        foregroundConfidenceData: sample.personMask.foregroundConfidenceData ? decodeFloat32(sample.personMask.foregroundConfidenceData) : null,
        backgroundConfidenceData: sample.personMask.backgroundConfidenceData ? decodeFloat32(sample.personMask.backgroundConfidenceData) : null,
      },
      landmarks: sample.landmarks,
      pixelData: new Uint8ClampedArray(decodeBytes(sample.pixelData)),
      pixelWidth: sample.pixelWidth,
      pixelHeight: sample.pixelHeight,
    });
    if (!sample.landmarks || sample.faceCount !== 1) {
      return { example: sample.example, faceCount: sample.faceCount, segmentation, backgroundStatus: 'unknown', headSizeStatus: 'unknown' };
    }
    const visual = evaluatePhotoVisual({
      faceDetectionAvailable: true,
      faceCount: 1,
      landmarks: sample.landmarks,
      blendshapes: [],
      facePose: { available: false },
      pixelMetrics: {
        brightness: 145, contrast: 38, sharpness: 48,
        backgroundBrightness: 242, backgroundSpread: 8, backgroundSaturation: 4,
        edgeBackgroundBrightness: 242, edgeBackgroundSpread: 8, edgeBackgroundDarkRatio: 0,
        clippedDarkRatio: 0.01, clippedLightRatio: 0.01,
        faceLightDifference: 8, eyeGlare: { available: false },
      },
      segmentation,
    });
    return {
      example: sample.example,
      faceCount: sample.faceCount,
      headTopDetected: segmentation.headTopDetected,
      headTopSource: segmentation.headTopSource,
      headHeightPct: segmentation.headHeightPct,
      background: segmentation.backgroundMetrics,
      backgroundStatus: visual.checks.find(item => item.id === 'background')?.status || 'unknown',
      headSizeStatus: visual.checks.find(item => item.id === 'head-size')?.status || 'unknown',
    };
  });

  const detectedFaces = evaluated.filter(item => item.faceCount === 1);
  const detectedHeadTops = detectedFaces.filter(item => item.headTopDetected);
  const backgroundWarnings = detectedFaces.filter(item => item.backgroundStatus === 'warning');
  console.log('State Department official photo examples segmentation:', JSON.stringify({
    source: OFFICIAL_EXAMPLES_URL,
    composite: rawResults.image,
    imageSha256,
    modelLabels: rawResults.modelLabels,
    samples: evaluated,
  }));

  expect(detectedFaces.length, 'The public sample image should yield facial landmarks on at least two of its four examples.').toBeGreaterThanOrEqual(2);
  expect(backgroundWarnings, 'Photos presented by the State Department under “Acceptable Visa Photos” must not be rejected by the background segmenter.').toHaveLength(0);
  expect(detectedHeadTops.length, 'Hair or person-silhouette masks should find the crown on at least half of the detected public examples.').toBeGreaterThanOrEqual(Math.ceil(detectedFaces.length / 2));
  expect(evaluated.filter(item => item.headTopSource === 'hair-mask').length, 'The dedicated hair segmenter should identify the crown on at least one non-covered example.').toBeGreaterThanOrEqual(1);

  testInfo.annotations.push({
    type: 'official-photo-examples',
    description: JSON.stringify({ imageSha256, detectedFaces: detectedFaces.length, detectedHeadTops: detectedHeadTops.length, backgroundWarnings: backgroundWarnings.length }),
  });
});
