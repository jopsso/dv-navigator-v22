import { createHash } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { evaluatePhotoSegmentationMasks, evaluatePhotoVisual } from '../lib/photo-checker.mjs';

// These are public examples explicitly labelled ACCEPTABLE / UNACCEPTABLE
// on the U.S. Department of State Passport Photos page. Passport examples are
// general image-quality references, not a DV-specific acceptance dataset.
const OFFICIAL_EXAMPLES = [
  {
    id: 'acceptable-white-background-woman',
    label: 'Acceptable — plain white background',
    expectedBackground: 'pass',
    url: 'https://travel.state.gov/en/passports/apply/help/photos/_jcr_content/root/container-sn-outer/container-main/container-content/container/accordion/item_1774360388110/photocarousel/carouselItems/item0/image.coreimg.png/1787882994199/us-passport-photo-background-example-1.png',
  },
  {
    id: 'acceptable-off-white-background-man',
    label: 'Acceptable — plain off-white background',
    expectedBackground: 'pass',
    url: 'https://travel.state.gov/en/passports/apply/help/photos/_jcr_content/root/container-sn-outer/container-main/container-content/container/accordion/item_1774360388110/photocarousel/carouselItems/item4/image.coreimg.jpeg/1787882992977/us-passport-photo-background-example-5.jpeg',
  },
  {
    id: 'acceptable-even-lit-man',
    label: 'Acceptable — even lighting without shadows',
    expectedBackground: 'pass',
    url: 'https://travel.state.gov/en/passports/apply/help/photos/_jcr_content/root/container-sn-outer/container-main/container-content/container/accordion/item_2/photocarousel/carouselItems/item0/image.coreimg.png/1787882997165/us-passport-photo-shadow-and-lighting-example-1.png',
  },
  {
    id: 'acceptable-even-lit-child',
    label: 'Acceptable — even lighting without shadows, child',
    expectedBackground: 'pass',
    url: 'https://travel.state.gov/en/passports/apply/help/photos/_jcr_content/root/container-sn-outer/container-main/container-content/container/accordion/item_2/photocarousel/carouselItems/item3/image.coreimg.png/1787882995973/us-passport-photo-shadow-and-lighting-example-4.png',
  },
  {
    id: 'acceptable-head-size-position-man',
    label: 'Acceptable — head size and position',
    expectedBackground: 'pass',
    url: 'https://travel.state.gov/en/passports/apply/help/photos/_jcr_content/root/container-sn-outer/container-main/container-content/container/accordion/item_1774360379128/photocarousel/carouselItems/item0/image.coreimg.png/1787882997978/us-passport-photo-size-and-position-example-1.png',
  },
  {
    id: 'acceptable-wheelchair-headrest-exception',
    label: 'Acceptable exception — wheelchair headrest on off-white background',
    expectedBackground: 'exception',
    url: 'https://travel.state.gov/en/passports/apply/help/photos/_jcr_content/root/container-sn-outer/container-main/container-content/container/accordion/item_1774360388110/photocarousel/carouselItems/item5/image.coreimg.jpeg/1787882997598/us-passport-photo-background-example-6.jpeg',
  },
  {
    id: 'unacceptable-textured-brick-background',
    label: 'Unacceptable — textured brick background',
    expectedBackground: 'warning',
    url: 'https://travel.state.gov/en/passports/apply/help/photos/_jcr_content/root/container-sn-outer/container-main/container-content/container/accordion/item_1774360388110/photocarousel/carouselItems/item1/image.coreimg.png/1787882998171/us-passport-photo-background-example-2.png',
  },
  {
    id: 'unacceptable-blue-background',
    label: 'Unacceptable — blue background',
    expectedBackground: 'warning',
    url: 'https://travel.state.gov/en/passports/apply/help/photos/_jcr_content/root/container-sn-outer/container-main/container-content/container/accordion/item_1774360388110/photocarousel/carouselItems/item2/image.coreimg.jpeg/1787882996971/us-passport-photo-background-example-3.jpeg',
  },
];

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

test('U.S. State Department labelled passport examples distinguish plain backgrounds and detect the crown', async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium', 'Run the government-image model validation once in Chromium.');
  test.setTimeout(240_000);

  const browserHeaders = {
    'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36',
    accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
    referer: 'https://travel.state.gov/en/passports/apply/help/photos.html',
  };
  const downloads = await Promise.all(OFFICIAL_EXAMPLES.map(async sample => {
    const attempts = [
      { source: 'official-direct', url: sample.url, headers: browserHeaders },
      {
        source: 'official-image-proxy',
        url: 'https://images.weserv.nl/?url=' + encodeURIComponent('ssl:' + new URL(sample.url).host + new URL(sample.url).pathname),
        headers: { 'user-agent': browserHeaders['user-agent'], accept: 'image/*,*/*;q=0.8' },
      },
      {
        source: 'official-image-proxy-fallback',
        url: 'https://wsrv.nl/?url=' + encodeURIComponent(sample.url),
        headers: { 'user-agent': browserHeaders['user-agent'], accept: 'image/*,*/*;q=0.8' },
      },
    ];
    const failures = [];
    for (const attempt of attempts) {
      try {
        const response = await fetch(attempt.url, {
          headers: attempt.headers,
          signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok) {
          failures.push({ source: attempt.source, status: response.status, reason: response.statusText });
          continue;
        }
        const contentType = response.headers.get('content-type') || '';
        if (!contentType.toLowerCase().startsWith('image/')) {
          failures.push({ source: attempt.source, status: response.status, reason: 'unexpected content-type: ' + contentType });
          continue;
        }
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.length <= 4_000 || bytes.length >= 2_000_000) {
          failures.push({ source: attempt.source, status: response.status, reason: 'image size outside allowed range: ' + bytes.length });
          continue;
        }
        return {
          ...sample,
          bytesBase64: bytes.toString('base64'),
          sha256: createHash('sha256').update(bytes).digest('hex'),
          sourceUsed: attempt.source,
          deliveryUrl: attempt.url,
        };
      } catch (error) {
        failures.push({ source: attempt.source, status: 0, reason: error?.message || 'network-error' });
      }
    }
    return { ...sample, blockedStatus: failures.map(item => item.status).join(','), blockedReason: JSON.stringify(failures) };
  }));
  const accessibleDownloads = downloads.filter(sample => sample.bytesBase64);
  const blockedDownloads = downloads.filter(sample => !sample.bytesBase64);
  const accessiblePositive = accessibleDownloads.filter(sample => sample.expectedBackground === 'pass');
  const accessibleNegative = accessibleDownloads.filter(sample => sample.expectedBackground === 'warning');
  const accessibleExceptions = accessibleDownloads.filter(sample => sample.expectedBackground === 'exception');
  console.log('State Department photo-example source availability:', JSON.stringify({
    accessible: accessibleDownloads.map(sample => ({ id: sample.id, source: sample.sourceUsed, sha256: sample.sha256 })),
    blocked: blockedDownloads.map(sample => ({ id: sample.id, status: sample.blockedStatus, reason: sample.blockedReason })),
  }));
  expect(accessiblePositive.length, 'At least three State Department examples labelled ACCEPTABLE must be downloadable. Blocked sources are reported explicitly.').toBeGreaterThanOrEqual(3);
  expect(accessibleNegative.length, 'At least one State Department example labelled UNACCEPTABLE must be downloadable as a negative control.').toBeGreaterThanOrEqual(1);
  expect(accessibleExceptions.length, 'The wheelchair/headrest exception must be tested separately from ordinary plain-background examples.').toBe(1);

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const rawResults = await page.evaluate(async ({ examples, models, visionModule, visionWasm }) => {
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
    const inferMaskCategories = ({ data, width, height, landmarks }) => {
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
        ? landmarks[1]
        : { x: 0.5, y: 0.5 };
      const foregroundCategory = modeAt(nose.x, nose.y);
      const cornerSamples = [
        modeAt(0.025, 0.025), modeAt(0.975, 0.025),
        modeAt(0.025, 0.975), modeAt(0.975, 0.975),
      ].filter(value => value !== null);
      const counts = new Map();
      for (const value of cornerSamples) counts.set(value, (counts.get(value) || 0) + 1);
      const backgroundCategory = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (foregroundCategory === null || backgroundCategory === undefined || foregroundCategory === backgroundCategory) {
        throw new Error('Cannot distinguish person and background mask classes from landmarks and corners.');
      }
      return { foregroundCategory, backgroundCategory, source: 'face-landmark-and-corner-samples' };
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
    for (const sample of examples) {
      const image = new Image();
      image.src = sample.dataUrl;
      await image.decode();
      const width = image.naturalWidth;
      const height = image.naturalHeight;
      const aspect = width / height;
      if (!width || !height || aspect < 0.85 || aspect > 1.15) {
        throw new Error(sample.id + ': official example is not a near-square photo (' + width + 'x' + height + ').');
      }
      const crop = document.createElement('canvas');
      crop.width = 512;
      crop.height = 512;
      const cropContext = crop.getContext('2d', { willReadFrequently: true });
      if (!cropContext) throw new Error('Canvas is unavailable for official examples.');
      cropContext.drawImage(image, 0, 0, width, height, 0, 0, 512, 512);

      const faceResult = faceLandmarker.detect(crop);
      const landmarks = Array.isArray(faceResult.faceLandmarks) && faceResult.faceLandmarks.length === 1
        ? faceResult.faceLandmarks[0].map(point => ({ x: point.x, y: point.y, z: point.z || 0 }))
        : null;
      // Run segmenters sequentially to mirror the app and keep memory use predictable.
      const hairResult = await segment(hairSegmenter, crop);
      const personResult = await segment(personSegmenter, crop);
      const hairMask = hairResult.categoryMask;
      const personMask = personResult.categoryMask;
      const hairConfidence = Array.isArray(hairResult.confidenceMasks) ? hairResult.confidenceMasks[hairCategory] : null;
      const personConfidenceMasks = Array.isArray(personResult.confidenceMasks) ? personResult.confidenceMasks : [];
      const personMaskData = new Uint8Array(personMask.getAsUint8Array());
      const maskCategories = personLabels.length === 1 && String(personLabels[0]).toLowerCase() === 'selfie'
        ? inferMaskCategories({ data: personMaskData, width: personMask.width, height: personMask.height, landmarks })
        : { foregroundCategory: personCategory, backgroundCategory };
      const resolvedPersonCategory = maskCategories.foregroundCategory;
      const resolvedBackgroundCategory = maskCategories.backgroundCategory;
      const isSingleSelfieConfidence = personLabels.length === 1
        && String(personLabels[0]).toLowerCase() === 'selfie'
        && personConfidenceMasks.length === 1;
      const personConfidence = isSingleSelfieConfidence
        ? personConfidenceMasks[0]
        : personConfidenceMasks[resolvedPersonCategory] || null;
      const backgroundConfidence = isSingleSelfieConfidence
        ? null
        : personConfidenceMasks[backgroundCategory] || null;
      const backgroundConfidenceData = backgroundConfidence?.getAsFloat32Array
        ? new Float32Array(backgroundConfidence.getAsFloat32Array())
        : personConfidence?.getAsFloat32Array && isSingleSelfieConfidence
          ? Float32Array.from(personConfidence.getAsFloat32Array(), value => 1 - value)
          : null;
      const personMaskData = new Uint8Array(personMask.getAsUint8Array());
      const personValueCounts = new Map();
      for (const value of personMaskData) personValueCounts.set(value, (personValueCounts.get(value) || 0) + 1);
      const sampleMaskPoint = (mask, nx, ny) => {
        if (!mask?.getAsFloat32Array) return null;
        const values = mask.getAsFloat32Array();
        const x = Math.max(0, Math.min(mask.width - 1, Math.floor(nx * mask.width)));
        const y = Math.max(0, Math.min(mask.height - 1, Math.floor(ny * mask.height)));
        return Number(values[y * mask.width + x].toFixed(4));
      };
      const nose = landmarks?.[1] || { x: 0.5, y: 0.5 };
      const personMaskDiagnostics = {
        categoryCounts: Object.fromEntries(personValueCounts),
        centerNoseCategory: personMaskData[Math.min(personMask.height - 1, Math.floor(nose.y * personMask.height)) * personMask.width
          + Math.min(personMask.width - 1, Math.floor(nose.x * personMask.width))],
        topLeftCategory: personMaskData[0],
        bottomRightCategory: personMaskData[personMaskData.length - 1],
        confidenceMaskCount: personConfidenceMasks.length,
        confidenceMasks: personConfidenceMasks.map(mask => ({
          atNose: sampleMaskPoint(mask, nose.x, nose.y),
          atTopLeft: sampleMaskPoint(mask, 0.03, 0.03),
          atBottomRight: sampleMaskPoint(mask, 0.97, 0.97),
        })),
      };

      const pixelsCanvas = document.createElement('canvas');
      pixelsCanvas.width = 160;
      pixelsCanvas.height = 160;
      const pixelsContext = pixelsCanvas.getContext('2d', { willReadFrequently: true });
      if (!pixelsContext) throw new Error('Canvas pixel access is unavailable.');
      pixelsContext.drawImage(crop, 0, 0, 160, 160);
      const pixels = pixelsContext.getImageData(0, 0, 160, 160).data;

      results.push({
        id: sample.id,
        label: sample.label,
        expectedBackground: sample.expectedBackground,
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
          foregroundCategory: resolvedPersonCategory,
          backgroundCategory: resolvedBackgroundCategory,
          data: encodeBase64(personMaskData),
          foregroundConfidenceData: personConfidence?.getAsFloat32Array ? encodeBase64(personConfidence.getAsFloat32Array()) : null,
          backgroundConfidenceData: backgroundConfidenceData ? encodeBase64(backgroundConfidenceData) : null,
        },
        personMaskDiagnostics,
        personConfidenceMaskCount: personConfidenceMasks.length,
        personCategoryDiagnostics: { ...maskCategories, uniqueValues: [...new Set(personMaskData)].slice(0, 8) },
        hasDerivedBackgroundConfidence: Boolean(backgroundConfidenceData),
        pixelData: encodeBase64(pixels),
        pixelWidth: 160,
        pixelHeight: 160,
      });
      hairResult.close?.();
      personResult.close?.();
    }

    faceLandmarker.close?.();
    hairSegmenter.close?.();
    personSegmenter.close?.();
    return { modelLabels: { hair: hairLabels, person: personLabels }, results };
  }, {
    examples: accessibleDownloads.map(sample => ({
      id: sample.id,
      label: sample.label,
      expectedBackground: sample.expectedBackground,
      dataUrl: 'data:image/' + (sample.url.toLowerCase().endsWith('.png') ? 'png' : 'jpeg') + ';base64,' + sample.bytesBase64,
    })),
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
      return {
        id: sample.id, label: sample.label, expectedBackground: sample.expectedBackground,
        faceCount: sample.faceCount, segmentation,
        backgroundStatus: 'unknown', headTopDetected: segmentation.headTopDetected,
      };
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
      id: sample.id,
      label: sample.label,
      expectedBackground: sample.expectedBackground,
      faceCount: sample.faceCount,
      headTopDetected: segmentation.headTopDetected,
      headTopSource: segmentation.headTopSource,
      headHeightPct: segmentation.headHeightPct,
      background: segmentation.backgroundMetrics,
      backgroundStatus: visual.checks.find(item => item.id === 'background')?.status || 'unknown',
      headSizeStatus: visual.checks.find(item => item.id === 'head-size')?.status || 'unknown',
    };
  });

  const eligiblePositive = evaluated.filter(item => item.expectedBackground === 'pass' && item.faceCount === 1);
  const cleanPositive = eligiblePositive.filter(item => item.backgroundStatus === 'pass');
  const falseWarnings = eligiblePositive.filter(item => item.backgroundStatus === 'warning');
  const eligibleNegative = evaluated.filter(item => item.expectedBackground === 'warning' && item.faceCount === 1);
  const detectedNegativeWarnings = eligibleNegative.filter(item => item.backgroundStatus === 'warning');
  const detectedFaces = evaluated.filter(item => item.faceCount === 1);
  const detectedHeadTops = detectedFaces.filter(item => item.headTopDetected);
  const hairMaskCrowns = detectedFaces.filter(item => item.headTopSource === 'hair-mask');

  console.log('U.S. State Department official passport photo examples segmentation:', JSON.stringify({
    source: 'https://travel.state.gov/en/passports/apply/help/photos.html',
    delivery: 'Official source first; exact same public image may be retrieved through images.weserv.nl/wsrv.nl when travel.state.gov denies runner traffic.',
    scope: 'passport photo quality examples; not a DV-specific acceptance dataset',
    samples: evaluated,
    deliveredSources: accessibleDownloads.map(sample => ({ id: sample.id, source: sample.sourceUsed, sha256: sample.sha256 })),
    blockedSources: blockedDownloads.map(sample => ({ id: sample.id, status: sample.blockedStatus, reason: sample.blockedReason })),
    exceptionExamples: evaluated.filter(item => item.expectedBackground === 'exception'),
    modelLabels: rawResults.modelLabels,
    personMaskDiagnostics: rawResults.results.map(sample => ({ id: sample.id, ...sample.personMaskDiagnostics, categorySource: sample.personCategoryDiagnostics })),
  }));

  expect(eligiblePositive.length, 'At least three officially acceptable State Department samples must produce a face detection.').toBeGreaterThanOrEqual(3);
  expect(falseWarnings, 'Plain white/off-white and evenly lit State Department acceptable samples must not be warned as bad backgrounds.').toHaveLength(0);
  expect(cleanPositive.length, 'All accepted plain-background examples with detected faces must pass the background check.').toBe(eligiblePositive.length);
  expect(detectedNegativeWarnings.length, 'The model must still identify the official textured/blue background examples as warnings.').toBe(eligibleNegative.length);
  expect(detectedHeadTops.length, 'Hair or person-silhouette masks should find the crown on most detected public examples.').toBeGreaterThanOrEqual(Math.ceil(detectedFaces.length * 0.6));
  expect(hairMaskCrowns.length, 'The dedicated hair segmenter should identify the crown on at least one non-covered example.').toBeGreaterThanOrEqual(1);

  testInfo.annotations.push({
    type: 'official-photo-examples',
    description: JSON.stringify({
      sources: evaluated.map(item => ({ id: item.id, faceCount: item.faceCount, backgroundStatus: item.backgroundStatus, headTopSource: item.headTopSource || null })),
      deliveredSources: accessibleDownloads.map(sample => ({ id: sample.id, source: sample.sourceUsed, sha256: sample.sha256 })),
      blockedSources: blockedDownloads.map(sample => ({ id: sample.id, status: sample.blockedStatus, reason: sample.blockedReason })),
      exceptionExamples: evaluated.filter(item => item.expectedBackground === 'exception').map(item => ({ id: item.id, faceCount: item.faceCount, backgroundStatus: item.backgroundStatus, headTopSource: item.headTopSource || null })),
      cleanPositive: cleanPositive.length,
      falseWarnings: falseWarnings.length,
      negativeWarningsDetected: detectedNegativeWarnings.length,
      detectedHeadTops: detectedHeadTops.length,
      hairMaskCrowns: hairMaskCrowns.length,
    }),
  });
});
