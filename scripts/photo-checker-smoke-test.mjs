import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getFacePoseMetrics } from '../lib/dv-smart-photo-validator.mjs';
import { createDvJpegBlob } from '../lib/photo-jpeg-export.mjs';
import {
  analyzePhotoPixels,
  evaluatePhotoEyeGlare,
  buildPhotoAnalysisInsights,
  buildPhotoExportAudit,
  canDownloadPhotoExport,
  evaluatePhotoMetadata,
  evaluatePhotoSegmentationMasks,
  evaluatePhotoVisual,
  evaluatePhotoLandmarkQuality,
  getPhotoCropPlan,
  getAdjustedPhotoCropPlan,
  getPhotoCropMetrics,
  PHOTO_MAX_BYTES,
  PHOTO_MIN_BYTES,
  PHOTO_DV_REQUIREMENTS,
  PHOTO_MAX_DECODE_BYTES,
  PHOTO_MANUAL_CHECKS,
  detectPhotoFormat,
  getPhotoFileAssessment,
  getPhotoResultStatus,
} from '../lib/photo-checker.mjs';

const valid = { jpegSignature: true, sizeBytes: 180_000, width: 600, height: 600, readable: true };
const cases = [
  ['valid DV JPEG passes', valid, 'pass'],
  ['non-JPEG fails', { ...valid, jpegSignature: false }, 'fail'],
  ['file over 240 kB fails', { ...valid, sizeBytes: PHOTO_MAX_BYTES + 1 }, 'fail'],
  ['wrong dimensions fail', { ...valid, width: 1200, height: 1200 }, 'fail'],
  ['non-square image fails', { ...valid, width: 800, height: 600 }, 'fail'],
  ['unreadable file fails', { ...valid, readable: false }, 'fail'],
  ['240 kB boundary passes', { ...valid, sizeBytes: PHOTO_MAX_BYTES }, 'pass'],
  ['zero-byte file fails', { ...valid, sizeBytes: 0 }, 'fail'],
  ['compression above 20:1 fails', { ...valid, sizeBytes: 53_999 }, 'fail'],
  ['compression at 20:1 passes', { ...valid, sizeBytes: 54_000 }, 'pass'],
];
for (const [name, input, expected] of cases) {
  assert.equal(evaluatePhotoMetadata(input).technicalStatus, expected, name);
}
assert.equal(PHOTO_MIN_BYTES, 54_000, '600 × 600 24-bit RGB requires at least 54 kB for a 20:1 maximum compression ratio');
assert.equal(PHOTO_DV_REQUIREMENTS.digitalImage.minimumBytesForCompressionRatio, PHOTO_MIN_BYTES);

function createMockJpegCanvas(sizeForQuality) {
  const qualities = [];
  return {
    qualities,
    toBlob(callback, mimeType, quality) {
      qualities.push(quality);
      const size = Math.max(0, Math.round(sizeForQuality(quality)));
      callback(new Blob([new Uint8Array(size)], { type: mimeType }));
    },
  };
}

const highestQualityCanvas = createMockJpegCanvas(quality => 60_000 + quality * 20_000);
const highestQualityResult = await createDvJpegBlob(highestQualityCanvas);
assert.equal(highestQualityResult.quality, 1, 'the exporter keeps maximum JPEG quality when it already meets both limits');
assert.ok(highestQualityResult.blob.size >= PHOTO_MIN_BYTES && highestQualityResult.blob.size <= PHOTO_MAX_BYTES);

const qualitySearchCanvas = createMockJpegCanvas(quality => 25_000 + quality * 280_000);
const qualitySearchResult = await createDvJpegBlob(qualitySearchCanvas);
assert.ok(qualitySearchResult.blob.size >= PHOTO_MIN_BYTES && qualitySearchResult.blob.size <= PHOTO_MAX_BYTES,
  'the exporter searches for JPEG quality that satisfies both the 20:1 ratio and 240 kB cap');
assert.ok(qualitySearchResult.quality > 0 && qualitySearchResult.quality < 1,
  'the exporter lowers quality only when the maximum-quality file is too large');
assert.ok(qualitySearchCanvas.qualities.length <= 17, 'quality search is bounded to a small number of encodes');

const belowMinimumCanvas = createMockJpegCanvas(quality => 20_000 + quality * 25_000);
await assert.rejects(
  () => createDvJpegBlob(belowMinimumCanvas),
  /При максимальном качестве/,
  'the exporter explains when the browser encoder cannot meet the minimum implied by 20:1'
);

const jpegHeader = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01]);
const pngHeader = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const webpHeader = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
const avifHeader = Uint8Array.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66]);
assert.equal(detectPhotoFormat(jpegHeader), 'jpeg');
assert.equal(detectPhotoFormat(pngHeader), 'png');
assert.equal(detectPhotoFormat(webpHeader), 'webp');
assert.equal(detectPhotoFormat(avifHeader), 'avif');
assert.equal(detectPhotoFormat(new Uint8Array([1, 2, 3, 4])), 'unknown');

const jpegWithoutExtension = getPhotoFileAssessment({
  headerBytes: jpegHeader, sizeBytes: 100_000, mimeType: 'application/octet-stream', fileName: 'family-photo',
});
assert.equal(jpegWithoutExtension.isJpeg, true, 'JPEG signature is authoritative even without .jpg extension');
assert.equal(jpegWithoutExtension.canDecode, true);
const jpegWithWrongExtension = getPhotoFileAssessment({
  headerBytes: jpegHeader, sizeBytes: 100_000, mimeType: 'image/png', fileName: 'family-photo.png',
});
assert.equal(jpegWithWrongExtension.isJpeg, true, 'real JPEG bytes are not rejected because of a misleading extension or MIME type');
const pngAsPhoto = getPhotoFileAssessment({
  headerBytes: pngHeader, sizeBytes: 10_000, mimeType: 'image/png', fileName: 'portrait.png',
});
assert.equal(pngAsPhoto.format, 'png');
assert.equal(pngAsPhoto.canDecode, true, 'PNG can be decoded for diagnostics, but it is not a final DV JPEG');
assert.equal(pngAsPhoto.isJpeg, false);
const oversizedPhoto = getPhotoFileAssessment({
  headerBytes: jpegHeader, sizeBytes: PHOTO_MAX_DECODE_BYTES + 1, mimeType: 'image/jpeg', fileName: 'large.jpg',
});
assert.equal(oversizedPhoto.canDecode, false);
assert.equal(oversizedPhoto.tooLargeToDecode, true);
assert.match(oversizedPhoto.issue, /25 MB/);
const emptyPhoto = getPhotoFileAssessment({ headerBytes: jpegHeader, sizeBytes: 0 });
assert.equal(emptyPhoto.canDecode, false);
assert.match(emptyPhoto.issue, /пустой/);
const spoofedMime = getPhotoFileAssessment({
  headerBytes: new Uint8Array([0, 1, 2]), sizeBytes: 1200, mimeType: 'image/jpeg', fileName: 'photo.jpg',
});
assert.equal(spoofedMime.isJpeg, false, 'MIME type and extension cannot convert non-JPEG bytes into JPEG');
assert.equal(getPhotoResultStatus({ technicalStatus: 'fail', visualStatus: 'pass' }), 'technical-warning');
assert.equal(getPhotoResultStatus({ technicalStatus: 'pass', visualStatus: 'review', unknownCount: 2 }), 'review');
assert.equal(getPhotoResultStatus({ technicalStatus: 'pass', visualStatus: 'warning', warningCount: 1 }), 'warning');
assert.equal(getPhotoResultStatus({ technicalStatus: 'pass', visualStatus: 'pass' }), 'pass');
assert.equal(PHOTO_MANUAL_CHECKS.length, 10, 'shared checklist is used by the UI and final export audit');
assert.equal(PHOTO_DV_REQUIREMENTS.version, 'DV-ENTRY-PHOTO-2026-12-02');
assert.equal(PHOTO_DV_REQUIREMENTS.digitalImage.width, 600);
assert.equal(PHOTO_DV_REQUIREMENTS.digitalImage.height, 600);
assert.equal(PHOTO_DV_REQUIREMENTS.digitalImage.maxBytes, PHOTO_MAX_BYTES);
assert.equal(PHOTO_DV_REQUIREMENTS.digitalImage.maxCompressionRatio, 20);
assert.equal(PHOTO_DV_REQUIREMENTS.composition.headHeightMinPct, 50);
assert.equal(PHOTO_DV_REQUIREMENTS.composition.headHeightMaxPct, 69);
assert.equal(PHOTO_DV_REQUIREMENTS.composition.eyeLineFromBottomMinPct, 56);
assert.equal(PHOTO_DV_REQUIREMENTS.composition.eyeLineFromBottomMaxPct, 69);
assert.equal(PHOTO_DV_REQUIREMENTS.composition.targetEyeLineFromTopPct, 38);
assert.ok(PHOTO_DV_REQUIREMENTS.sourceUrls.every(url => url.startsWith('https://travel.state.gov/')));

const landmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
landmarks[10] = { x: 0.5, y: 0.2, z: 0 };
landmarks[152] = { x: 0.5, y: 0.705, z: 0 };
landmarks[33] = { x: 0.4, y: 0.42, z: 0 };
landmarks[263] = { x: 0.6, y: 0.42, z: 0 };
landmarks[234] = { x: 0.34, y: 0.5, z: 0 };
landmarks[454] = { x: 0.66, y: 0.5, z: 0 };
landmarks[1] = { x: 0.5, y: 0.55, z: 0 };
const reliableLandmarkQuality = evaluatePhotoLandmarkQuality(landmarks);
assert.equal(reliableLandmarkQuality.level, 'high', 'plausible in-frame facial geometry is suitable for guided measurement');
assert.match(reliableLandmarkQuality.detail, /не вероятность правильного распознавания/);
const outOfFrameLandmarks = landmarks.map(point => ({ ...point }));
outOfFrameLandmarks[152] = { ...outOfFrameLandmarks[152], y: 1.04 };
assert.equal(evaluatePhotoLandmarkQuality(outOfFrameLandmarks).level, 'review',
  'landmarks outside the image must require a manual check instead of being treated as precise');
const incompleteLandmarks = landmarks.map(point => ({ ...point }));
incompleteLandmarks[33] = null;
assert.equal(evaluatePhotoLandmarkQuality(incompleteLandmarks).level, 'unknown',
  'missing eye coordinates must not produce a confidence pass');

const blendshapes = [
  { categoryName: 'eyeBlinkLeft', score: 0.02 },
  { categoryName: 'eyeBlinkRight', score: 0.03 },
  { categoryName: 'mouthSmileLeft', score: 0.05 },
  { categoryName: 'mouthSmileRight', score: 0.04 },
  { categoryName: 'jawOpen', score: 0.01 },
];
const pixels = {
  brightness: 165,
  contrast: 48,
  sharpness: 50,
  backgroundBrightness: 232,
  backgroundSpread: 8,
  backgroundSaturation: 12,
  clippedDarkRatio: 0.01,
  clippedLightRatio: 0.01,
  faceClippedDarkRatio: 0,
  faceClippedLightRatio: 0,
};

const eyeLandmarks = landmarks.map(point => ({ ...point }));
eyeLandmarks[33] = { x: 0.34, y: 0.42, z: 0 };
eyeLandmarks[133] = { x: 0.42, y: 0.42, z: 0 };
eyeLandmarks[159] = { x: 0.38, y: 0.412, z: 0 };
eyeLandmarks[145] = { x: 0.38, y: 0.428, z: 0 };
eyeLandmarks[263] = { x: 0.66, y: 0.42, z: 0 };
eyeLandmarks[362] = { x: 0.58, y: 0.42, z: 0 };
eyeLandmarks[386] = { x: 0.62, y: 0.412, z: 0 };
eyeLandmarks[374] = { x: 0.62, y: 0.428, z: 0 };

const neutralEyePixels = new Uint8ClampedArray(100 * 100 * 4);
for (let i = 0; i < 100 * 100; i += 1) {
  neutralEyePixels[i * 4] = 100;
  neutralEyePixels[i * 4 + 1] = 100;
  neutralEyePixels[i * 4 + 2] = 100;
  neutralEyePixels[i * 4 + 3] = 255;
}
const noGlare = evaluatePhotoEyeGlare({
  pixelData: neutralEyePixels, pixelWidth: 100, pixelHeight: 100, landmarks: eyeLandmarks,
});
assert.equal(noGlare.available, true);
assert.equal(noGlare.brightNeutralRatio, 0);
assert.equal(noGlare.largestHighlightCluster, 0);

const glarePixels = new Uint8ClampedArray(neutralEyePixels);
for (const [x0, y0] of [[30, 40], [54, 40]]) {
  for (let y = y0; y < y0 + 4; y += 1) {
    for (let x = x0; x < x0 + 5; x += 1) {
      const offset = (y * 100 + x) * 4;
      glarePixels[offset] = 255;
      glarePixels[offset + 1] = 255;
      glarePixels[offset + 2] = 255;
    }
  }
}
const detectedGlare = evaluatePhotoEyeGlare({
  pixelData: glarePixels, pixelWidth: 100, pixelHeight: 100, landmarks: eyeLandmarks,
});
assert.equal(detectedGlare.available, true);
assert.ok(detectedGlare.brightNeutralRatio >= 0.1);
assert.ok(detectedGlare.largestHighlightCluster >= 5);

assert.equal(evaluatePhotoEyeGlare({ pixelData: neutralEyePixels, pixelWidth: 100, pixelHeight: 100 }).available, false);

const identityPose = getFacePoseMetrics({
  rows: 4,
  columns: 4,
  data: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
});
assert.equal(identityPose.available, true);
assert.ok(Math.abs(identityPose.yawDegrees) < 0.01);
assert.ok(Math.abs(identityPose.pitchDegrees) < 0.01);
assert.ok(Math.abs(identityPose.rollDegrees) < 0.01);
const yawRadians = 18 * Math.PI / 180;
const yawCos = Math.cos(yawRadians);
const yawSin = Math.sin(yawRadians);
const turnedPose = getFacePoseMetrics({
  rows: 4,
  columns: 4,
  data: [yawCos, 0, -yawSin, 0, 0, 1, 0, 0, yawSin, 0, yawCos, 0, 0, 0, 0, 1],
});
assert.equal(turnedPose.available, true);
assert.ok(Math.abs(Math.abs(turnedPose.yawDegrees) - 18) < 0.1);
const pitchRadians = -12 * Math.PI / 180;
const pitchCos = Math.cos(pitchRadians);
const pitchSin = Math.sin(pitchRadians);
const pitchedPose = getFacePoseMetrics({
  rows: 4,
  columns: 4,
  data: [1, 0, 0, 0, 0, pitchCos, pitchSin, 0, 0, -pitchSin, pitchCos, 0, 0, 0, 0, 1],
});
assert.equal(pitchedPose.available, true);
assert.ok(Math.abs(Math.abs(pitchedPose.pitchDegrees) - 12) < 0.1);
const rollRadians = 7 * Math.PI / 180;
const rollCos = Math.cos(rollRadians);
const rollSin = Math.sin(rollRadians);
const rolledPose = getFacePoseMetrics({
  rows: 4,
  columns: 4,
  data: [rollCos, rollSin, 0, 0, -rollSin, rollCos, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
});
assert.equal(rolledPose.available, true);
assert.ok(Math.abs(Math.abs(rolledPose.rollDegrees) - 7) < 0.1);
assert.equal(getFacePoseMetrics(null).available, false);

const clean = evaluatePhotoVisual({
  faceDetectionAvailable: true,
  faceCount: 1,
  landmarks,
  blendshapes,
  pixelMetrics: pixels,
});
assert.equal(clean.visualStatus, 'review');
assert.equal(clean.warningCount, 0);
assert.equal(clean.measurements.landmarkQuality.level, 'high');
assert.equal(clean.measurements.eyeLineFromTopPct, 42);
assert.equal(clean.measurements.eyeLineRangeFromTopPct.min, 31);
assert.equal(clean.measurements.eyeLineRangeFromTopPct.max, 44);

assert.equal(clean.unknownCount, 5, 'hairline, 3D pose, glare, accessories and full-face visibility need manual review');
for (const id of ['eye-line', 'centering', 'eyes', 'expression']) {
  assert.equal(clean.checks.find(item => item.id === id).status, 'pass');
}
assert.equal(clean.checks.find(item => item.id === 'frontal').status, 'unknown', '2D landmarks alone do not prove a frontal pose');
assert.equal(clean.checks.find(item => item.id === 'head-size').status, 'unknown');
const cleanWith3dPose = evaluatePhotoVisual({
  faceDetectionAvailable: true,
  faceCount: 1,
  landmarks,
  blendshapes,
  pixelMetrics: pixels,
  facePose: identityPose,
});
assert.equal(cleanWith3dPose.checks.find(item => item.id === 'frontal').status, 'pass');
const turnedVisual = evaluatePhotoVisual({
  faceDetectionAvailable: true,
  faceCount: 1,
  landmarks,
  blendshapes,
  pixelMetrics: pixels,
  facePose: turnedPose,
});
assert.equal(turnedVisual.checks.find(item => item.id === 'frontal').status, 'warning');
assert.match(clean.checks.find(item => item.id === 'head-size').detail, /верх головы|верх волос/i);
assert.equal(clean.checks.find(item => item.id === 'accessories').status, 'unknown', 'accessory absence is never inferred');
assert.equal(clean.checks.find(item => item.id === 'face-visibility').status, 'unknown', 'full face visibility requires manual review');
assert.equal(clean.checks.find(item => item.id === 'eye-glare').status, 'unknown', 'no glare signal does not prove absence of glasses');

const cleanInsights = buildPhotoAnalysisInsights(clean);
assert.equal(cleanInsights.priority, 'manual', 'uncertain hairline requires a manual check');
assert.equal(cleanInsights.assessedCount, clean.checks.length - clean.unknownCount);
assert.equal(cleanInsights.unknownCount, 5);
assert.ok(cleanInsights.actions.some(item => item.id === 'head-size'));
assert.equal(cleanInsights.actions[0].id, 'face-visibility', 'full-face visibility is surfaced as a priority manual check');
assert.equal(cleanInsights.actions[1].id, 'accessories', 'accessory requirements are surfaced next');
assert.match(cleanInsights.actions.find(item => item.id === 'head-size').instruction, /макушки/);


const hairMaskData = new Uint8Array(100 * 100);
for (let y = 15; y <= 30; y += 1) {
  for (let x = 35; x <= 65; x += 1) hairMaskData[y * 100 + x] = 1;
}
const personMaskData = new Uint8Array(20 * 20);
for (let y = 5; y < 15; y += 1) {
  for (let x = 6; x < 14; x += 1) personMaskData[y * 20 + x] = 1;
}
const backgroundPixels = new Uint8ClampedArray(20 * 20 * 4);
for (let i = 0; i < 20 * 20; i += 1) {
  backgroundPixels[i * 4] = 242;
  backgroundPixels[i * 4 + 1] = 242;
  backgroundPixels[i * 4 + 2] = 242;
  backgroundPixels[i * 4 + 3] = 255;
}
const segmentationLandmarks = landmarks.map(point => ({ ...point }));
segmentationLandmarks[10] = { x: 0.5, y: 0.35, z: 0 };
segmentationLandmarks[152] = { x: 0.5, y: 0.75, z: 0 };
segmentationLandmarks[234] = { x: 0.35, y: 0.52, z: 0 };
segmentationLandmarks[454] = { x: 0.65, y: 0.52, z: 0 };
const segmentationReport = evaluatePhotoSegmentationMasks({
  hairMask: { width: 100, height: 100, data: hairMaskData },
  personMask: { width: 20, height: 20, data: personMaskData },
  landmarks: segmentationLandmarks,
  pixelData: backgroundPixels,
  pixelWidth: 20,
  pixelHeight: 20,
});
assert.equal(segmentationReport.available, true);
assert.equal(segmentationReport.hairDetected, true);
assert.ok(Math.abs(segmentationReport.headHeightPct - 60) < 1, 'hair segmentation measures chin-to-hair height');
assert.ok(segmentationReport.backgroundMetrics.brightness > 240, 'background-only pixels are measured');

// Exercise several valid hairline heights and mask widths. This verifies the
// geometry evaluator, not the neural segmenter's accuracy on real hair types.
for (const [expectedHeight, topRow, leftEdge, rightEdge] of [
  [52, 23, 39, 61],
  [60, 15, 42, 58],
  [68, 7, 36, 64],
]) {
  const variantHairMask = new Uint8Array(100 * 100);
  for (let y = topRow; y <= topRow + 12; y += 1) {
    for (let x = leftEdge; x <= rightEdge; x += 1) variantHairMask[y * 100 + x] = 1;
  }
  const variant = evaluatePhotoSegmentationMasks({
    hairMask: { width: 100, height: 100, data: variantHairMask },
    personMask: { width: 20, height: 20, data: personMaskData },
    landmarks: segmentationLandmarks,
  });
  assert.equal(variant.hairDetected, true, 'valid hair contour is detected');
  assert.ok(Math.abs(variant.headHeightPct - expectedHeight) < 1.2, 'measured height remains stable across mask geometries');
}

const sparseHairMask = new Uint8Array(100 * 100);
for (const y of [15, 16, 17]) {
  sparseHairMask[y * 100 + 50] = 1;
  sparseHairMask[y * 100 + 51] = 1;
}
const sparseHair = evaluatePhotoSegmentationMasks({
  hairMask: { width: 100, height: 100, data: sparseHairMask },
  personMask: { width: 20, height: 20, data: personMaskData },
  landmarks: segmentationLandmarks,
});
assert.equal(sparseHair.hairDetected, false, 'sparse mask noise is not accepted as a hairline');
const segmentedVisual = evaluatePhotoVisual({
  faceDetectionAvailable: true,
  faceCount: 1,
  landmarks: segmentationLandmarks,
  blendshapes,
  pixelMetrics: pixels,
  segmentation: segmentationReport,
});
assert.equal(segmentedVisual.checks.find(item => item.id === 'head-size').status, 'pass');
assert.equal(segmentedVisual.checks.find(item => item.id === 'background').status, 'pass');

// White/off-white does not have a government-published luminance threshold.
// Keep a light, neutral sample near the implementation cutoff in manual review,
// rather than telling the applicant that the background is definitely wrong.
const borderlineOffWhiteVisual = evaluatePhotoVisual({
  faceDetectionAvailable: true,
  faceCount: 1,
  landmarks: segmentationLandmarks,
  blendshapes,
  pixelMetrics: pixels,
  segmentation: {
    ...segmentationReport,
    backgroundMetrics: {
      ...segmentationReport.backgroundMetrics,
      brightness: 190,
      spread: 16,
      saturation: 3,
      darkRatio: 0.002,
    },
  },
});
const borderlineBackgroundCheck = borderlineOffWhiteVisual.checks.find(item => item.id === 'background');
assert.equal(borderlineBackgroundCheck.status, 'unknown',
  'borderline light neutral backgrounds require visual review, not an automatic warning');
assert.match(borderlineBackgroundCheck.detail, /пограничной зоне/);
const borderlineBackgroundInsights = buildPhotoAnalysisInsights({ checks: [borderlineBackgroundCheck] });
assert.equal(borderlineBackgroundInsights.priority, 'manual');
assert.match(borderlineBackgroundInsights.actions[0].instruction, /не переснимайте фото только из-за пограничного числового показателя/);

// The public negative controls remain clear warnings after introducing the
// intermediate state: textured brick and strongly coloured blue backgrounds.
const negativeBackgrounds = [
  { label: 'textured brick', brightness: 239.6, spread: 32, saturation: 12.5, darkRatio: 0 },
  { label: 'blue background', brightness: 194.2, spread: 18, saturation: 64, darkRatio: 0 },
];
for (const sample of negativeBackgrounds) {
  const visual = evaluatePhotoVisual({
    faceDetectionAvailable: true,
    faceCount: 1,
    landmarks: segmentationLandmarks,
    blendshapes,
    pixelMetrics: pixels,
    segmentation: {
      ...segmentationReport,
      backgroundMetrics: {
        ...segmentationReport.backgroundMetrics,
        brightness: sample.brightness,
        spread: sample.spread,
        saturation: sample.saturation,
        darkRatio: sample.darkRatio,
      },
    },
  });
  assert.equal(visual.checks.find(item => item.id === 'background').status, 'warning',
    sample.label + ' remains a clear background warning');
}
const noHair = evaluatePhotoSegmentationMasks({
  hairMask: { width: 100, height: 100, data: new Uint8Array(100 * 100) },
  personMask: { width: 20, height: 20, data: personMaskData },
  landmarks: segmentationLandmarks,
  pixelData: backgroundPixels,
  pixelWidth: 20,
  pixelHeight: 20,
});
assert.equal(noHair.hairDetected, false);
assert.equal(evaluatePhotoVisual({
  faceDetectionAvailable: true,
  faceCount: 1,
  landmarks: segmentationLandmarks,
  blendshapes,
  pixelMetrics: pixels,
  segmentation: noHair,
}).checks.find(item => item.id === 'head-size').status, 'unknown', 'undetected hair is not marked as a pass');
const shadowPixels = new Uint8ClampedArray(backgroundPixels);
for (let i = 0; i < 40; i += 1) {
  shadowPixels[i * 4] = 75;
  shadowPixels[i * 4 + 1] = 75;
  shadowPixels[i * 4 + 2] = 75;
}
const shadowReport = evaluatePhotoSegmentationMasks({
  hairMask: { width: 100, height: 100, data: hairMaskData },
  personMask: { width: 20, height: 20, data: personMaskData },
  landmarks: segmentationLandmarks,
  pixelData: shadowPixels,
  pixelWidth: 20,
  pixelHeight: 20,
});
assert.ok(shadowReport.backgroundMetrics.darkRatio > 0, 'dark background pixels are counted');

// Foreground luminance must not leak into the background-only measurement.
// These are synthetic pixel fixtures, not real-photo demographic validation.
for (const [label, rgb] of [
  ['low foreground luminance', [38, 28, 24]],
  ['mid foreground luminance', [128, 92, 78]],
  ['high foreground luminance', [224, 190, 174]],
]) {
  const foregroundVariant = new Uint8ClampedArray(backgroundPixels);
  for (let y = 5; y < 15; y += 1) {
    for (let x = 6; x < 14; x += 1) {
      const offset = (y * 20 + x) * 4;
      foregroundVariant[offset] = rgb[0];
      foregroundVariant[offset + 1] = rgb[1];
      foregroundVariant[offset + 2] = rgb[2];
    }
  }
  const isolatedBackground = evaluatePhotoSegmentationMasks({
    hairMask: { width: 100, height: 100, data: hairMaskData },
    personMask: { width: 20, height: 20, data: personMaskData },
    landmarks: segmentationLandmarks,
    pixelData: foregroundVariant,
    pixelWidth: 20,
    pixelHeight: 20,
  });
  assert.ok(isolatedBackground.backgroundMetrics.brightness > 240, label + ' does not alter background brightness');
}

const unavailable = evaluatePhotoVisual({ faceDetectionAvailable: false, pixelMetrics: pixels });
assert.equal(unavailable.checks.find(item => item.id === 'face-detection').status, 'unknown');
assert.equal(unavailable.visualStatus, 'review');

const unavailablePixels = evaluatePhotoVisual({ faceDetectionAvailable: true, faceCount: 1, landmarks, blendshapes, pixelMetrics: null });
for (const id of ['background', 'exposure', 'sharpness', 'contrast', 'face-light']) {
  assert.equal(unavailablePixels.checks.find(item => item.id === id)?.status, 'unknown', id + ' must remain visible when pixel analysis fails');
}
const multiple = evaluatePhotoVisual({ faceDetectionAvailable: true, faceCount: 2, pixelMetrics: pixels });
assert.equal(multiple.checks.find(item => item.id === 'face-detection').status, 'warning');

const crop = getPhotoCropPlan(landmarks, 1200, 1200);
assert.ok(crop && crop.size <= 1200);
assert.ok(crop.x >= 0 && crop.y >= 0);
const measuredCrop = getPhotoCropPlan(segmentationLandmarks, 1200, 1200, segmentationReport);
assert.ok(measuredCrop && Math.abs(measuredCrop.size - 1200) < 5, 'crop uses detected full-head height');
assert.equal(measuredCrop.hairlineEstimateApplied, false);
assert.ok(measuredCrop.fullHeadHeight > 0, 'the crop plan retains the head-height estimate for live frame measurements');

const defaultAdjustedCrop = getAdjustedPhotoCropPlan(crop, 1200, 1200, 1, { x: 0, y: 0 });
assert.ok(defaultAdjustedCrop);
assert.equal(defaultAdjustedCrop.x, crop.x);
assert.equal(defaultAdjustedCrop.y, crop.y);
assert.equal(defaultAdjustedCrop.size, crop.size);
const zoomedCrop = getAdjustedPhotoCropPlan(crop, 1200, 1200, 1.2, { x: 0, y: 0 });
assert.ok(zoomedCrop.size < crop.size, 'zooming in narrows the exact export crop');
assert.ok(zoomedCrop.size >= 600, 'zoom cannot upscale a crop smaller than the required source area');
const pannedCrop = getAdjustedPhotoCropPlan(crop, 1200, 1200, 1, { x: 5, y: -4 });
assert.ok(pannedCrop.x > crop.x && pannedCrop.y < crop.y, 'drag adjustments move the same crop rectangle used by export');
const edgeCrop = getAdjustedPhotoCropPlan({ ...crop, x: 0, y: 0 }, 1200, 1200, 1.2, { x: -10, y: -10 });
assert.ok(edgeCrop.x >= 0 && edgeCrop.y >= 0);
assert.ok(edgeCrop.x + edgeCrop.size <= 1200 && edgeCrop.y + edgeCrop.size <= 1200);

const cropMetrics = getPhotoCropMetrics(landmarks, crop, 1200, 1200);
assert.ok(cropMetrics);
assert.ok(Math.abs(cropMetrics.headHeightPct - 60) < 0.5, 'base crop targets a 60% head height');
assert.ok(cropMetrics.eyeLineFromTopPct >= 31 && cropMetrics.eyeLineFromTopPct <= 44,
  'crop bounds preserve the official eye-line band when the source image limits the ideal 38% position');
assert.ok(Math.abs(cropMetrics.centerXPct - 50) < 0.5, 'base crop centres the face on the horizontal axis');
assert.equal(cropMetrics.headHeightEstimated, true);
assert.equal(cropMetrics.headHeightStatus, 'unknown', 'estimated hairline measurements never become an automatic pass');
assert.equal(cropMetrics.eyeLineStatus, 'pass', 'eye line uses the official 31–44% top-edge band');
assert.equal(cropMetrics.centeringStatus, 'pass');
const cropMetricsWithMeasuredHair = getPhotoCropMetrics(segmentationLandmarks, measuredCrop, 1200, 1200);
assert.equal(cropMetricsWithMeasuredHair.headHeightEstimated, false, 'measured hair segmentation is distinguished from an estimate');
assert.equal(cropMetricsWithMeasuredHair.headHeightStatus, 'pass', 'a measured hair mask can be assessed against the official head-height band');

assert.equal(getPhotoCropPlan(landmarks, 400, 300), null);
assert.equal(getPhotoCropPlan(null, 1000, 1000), null);
assert.throws(() => analyzePhotoPixels(null), /браузер/);



const eyesClosed = evaluatePhotoVisual({
  faceDetectionAvailable: true, faceCount: 1, landmarks,
  blendshapes: [
    { categoryName: 'eyeBlinkLeft', score: 0.8 },
    { categoryName: 'eyeBlinkRight', score: 0.7 },
    { categoryName: 'mouthSmileLeft', score: 0.02 },
    { categoryName: 'mouthSmileRight', score: 0.02 },
    { categoryName: 'jawOpen', score: 0.01 },
  ],
  pixelMetrics: pixels,
});
assert.equal(eyesClosed.checks.find(item => item.id === 'eyes').status, 'warning');
const eyesClosedInsights = buildPhotoAnalysisInsights(eyesClosed);
assert.equal(eyesClosedInsights.priority, 'high');
assert.equal(eyesClosedInsights.actions[0].id, 'eyes', 'critical face checks lead the action list');
assert.equal(eyesClosedInsights.actions[0].status, 'warning');


const smile = evaluatePhotoVisual({
  faceDetectionAvailable: true, faceCount: 1, landmarks,
  blendshapes: [
    { categoryName: 'eyeBlinkLeft', score: 0.02 },
    { categoryName: 'eyeBlinkRight', score: 0.02 },
    { categoryName: 'mouthSmileLeft', score: 0.8 },
    { categoryName: 'mouthSmileRight', score: 0.8 },
    { categoryName: 'jawOpen', score: 0.01 },
  ],
  pixelMetrics: pixels,
});
assert.equal(smile.checks.find(item => item.id === 'expression').status, 'warning');

const passingFileReport = evaluatePhotoMetadata(valid);
const exportAudit = buildPhotoExportAudit({
  technicalReport: passingFileReport,
  visualReport: clean,
  compressionRatio: 10,
});

const regionalSharpnessVisual = evaluatePhotoVisual({
  faceDetectionAvailable: true,
  faceCount: 1,
  landmarks,
  blendshapes,
  pixelMetrics: {
    ...pixels,
    regionSharpness: {
      available: true,
      face: { available: true, value: 42 },
      leftEye: { available: true, value: 31 },
      rightEye: { available: true, value: 28 },
      meanEyeSharpness: 29.5,
      calibrated: false,
    },
  },
});
const eyeSharpnessCheck = regionalSharpnessVisual.checks.find(item => item.id === 'eye-sharpness');
assert.equal(eyeSharpnessCheck.status, 'unknown',
  'regional eye sharpness stays advisory until a representative validation set calibrates its threshold');
assert.match(eyeSharpnessCheck.detail, /без калиброванного порога допуска/);
const eyeSharpnessAudit = buildPhotoExportAudit({
  technicalReport: passingFileReport,
  visualReport: regionalSharpnessVisual,
  compressionRatio: 10,
  manualChecks: ['quality'],
});
const eyeSharpnessAuditCheck = eyeSharpnessAudit.checks.find(item => item.id === 'eye-sharpness');
assert.equal(eyeSharpnessAuditCheck.status, 'unknown');
assert.equal(eyeSharpnessAuditCheck.manuallyConfirmed, true,
  'the existing quality manual review resolves only this new diagnostic unknown');
assert.equal(eyeSharpnessAudit.warningCount, 0);
assert.equal(eyeSharpnessAudit.technicalStatus, 'pass');
assert.equal(canDownloadPhotoExport({ audit: eyeSharpnessAudit, compressionRatio: 10 }), false,
  'one manual quality confirmation cannot bypass the remaining photo/export review');

const accessoryModelVisual = evaluatePhotoVisual({
  faceDetectionAvailable: true,
  faceCount: 1,
  landmarks,
  blendshapes,
  pixelMetrics: pixels,
  accessoryAnalysis: {
    available: true,
    calibrated: false,
    inferenceMs: 13.4,
    attributes: {
      left_eye_open: 0.96,
      right_eye_open: 0.93,
      eyeglasses: 0.88,
      mask: 0.04,
      sunglasses: 0.11,
    },
  },
});
const accessoryModelCheck = accessoryModelVisual.checks.find(item => item.id === 'accessories');
assert.equal(accessoryModelCheck.status, 'unknown',
  'FaceAttribNet must remain advisory and cannot auto-reject eyeglasses');
assert.match(accessoryModelCheck.detail, /обычные очки — 88%/);
assert.match(accessoryModelCheck.detail, /не калиброванные на DV-фотографиях/);
assert.equal(accessoryModelVisual.measurements.accessorySignals.eyeglasses, 0.88);
const accessoryModelAudit = buildPhotoExportAudit({
  technicalReport: passingFileReport,
  visualReport: accessoryModelVisual,
  compressionRatio: 10,
  manualChecks: ['glasses'],
});
const accessoryAuditCheck = accessoryModelAudit.checks.find(item => item.id === 'accessories');
assert.equal(accessoryAuditCheck.status, 'unknown');
assert.equal(accessoryAuditCheck.manuallyConfirmed, true,
  'the existing manual glasses check resolves only the accessory unknown');
assert.equal(canDownloadPhotoExport({ audit: accessoryModelAudit, compressionRatio: 10 }), false,
  'manual accessory confirmation cannot bypass remaining export review');


assert.equal(exportAudit.technicalStatus, 'pass');
assert.equal(exportAudit.finalStatus, 'review', 'manual review is required until all checks are confirmed');
assert.equal(exportAudit.unknownCount, 15, 'five AI unknowns and ten unconfirmed manual checklist items are explicit');
assert.equal(exportAudit.manualReview.complete, false);
assert.equal(exportAudit.manualReview.completedCount, 0);
assert.equal(exportAudit.unresolvedUnknownCount, 5);
assert.ok(exportAudit.checks.some(item => item.id === 'file-dimensions' && item.status === 'pass'));
assert.equal(canDownloadPhotoExport({ audit: exportAudit, compressionRatio: 10 }), false,
  'a technically valid file cannot be downloaded before manual confirmation');

const completedManualChecks = PHOTO_MANUAL_CHECKS.map(item => item.id);
const completedExportAudit = buildPhotoExportAudit({
  technicalReport: passingFileReport,
  visualReport: clean,
  compressionRatio: 10,
  manualChecks: completedManualChecks,
});
assert.equal(completedExportAudit.finalStatus, 'pass', 'all mapped AI unknowns are explicitly resolved by the corresponding manual checks');
assert.equal(completedExportAudit.manualReview.complete, true);
assert.equal(completedExportAudit.manualReview.completedCount, PHOTO_MANUAL_CHECKS.length);
assert.equal(completedExportAudit.unresolvedUnknownCount, 0);
assert.equal(completedExportAudit.unknownCount, 0, 'manual confirmations resolve unknown counts without pretending they were AI passes');
assert.ok(completedExportAudit.checks.filter(item => item.manuallyConfirmed).length >= 5);
assert.equal(canDownloadPhotoExport({ audit: completedExportAudit, compressionRatio: 10 }), true,
  'download becomes available only when all manual and technical checks pass');

const visualWarningAudit = buildPhotoExportAudit({
  technicalReport: passingFileReport,
  visualReport: smile,
  compressionRatio: 10,
  manualChecks: completedManualChecks,
});
assert.ok(visualWarningAudit.warningCount > 0);
assert.equal(visualWarningAudit.finalStatus, 'warning');
assert.equal(canDownloadPhotoExport({ audit: visualWarningAudit, compressionRatio: 10 }), false,
  'manual confirmation cannot override an automatic visual warning');
assert.equal(canDownloadPhotoExport({ audit: completedExportAudit, compressionRatio: 21 }), false,
  'compression above 20:1 must block export');

const exportWithWarnings = buildPhotoExportAudit({
  technicalReport: evaluatePhotoMetadata({ ...valid, sizeBytes: PHOTO_MAX_BYTES + 1 }),
  visualReport: smile,
  compressionRatio: 25,
  manualChecks: completedManualChecks,
});
assert.equal(exportWithWarnings.finalStatus, 'warning');
assert.ok(exportWithWarnings.checks.some(item => item.id === 'file-size' && item.status === 'warning'));
assert.ok(exportWithWarnings.checks.some(item => item.id === 'jpeg-compression-ratio' && item.status === 'warning'));

const exportWithoutVisualModel = buildPhotoExportAudit({
  technicalReport: passingFileReport,
  visualReport: null,
  compressionRatio: 10,
  manualChecks: completedManualChecks,
});
assert.equal(exportWithoutVisualModel.finalStatus, 'review');
assert.ok(exportWithoutVisualModel.unresolvedUnknownCount > 0, 'an unavailable visual model cannot be manually bypassed');
assert.ok(exportWithoutVisualModel.checks.some(item => item.id === 'visual-review' && item.status === 'unknown'));
assert.equal(canDownloadPhotoExport({ audit: exportWithoutVisualModel, compressionRatio: 10 }), false);

const darkBackground = evaluatePhotoVisual({
  faceDetectionAvailable: true, faceCount: 1, landmarks, blendshapes, 
  pixelMetrics: { ...pixels, edgeBackgroundBrightness: 145, edgeBackgroundSpread: 52, edgeBackgroundDarkRatio: 0.2 },
});
assert.equal(darkBackground.checks.find(item => item.id === 'background').status, 'warning');
assert.equal(buildPhotoAnalysisInsights(darkBackground).priority, 'medium');

// Whole-frame black clipping can come from dark hair or clothing. It must not
// trigger a face-exposure warning when the detected face itself is well exposed.
const darkClothingPhoto = evaluatePhotoVisual({
  faceDetectionAvailable: true, faceCount: 1, landmarks, blendshapes,
  pixelMetrics: {
    ...pixels,
    clippedDarkRatio: 0.22,
    clippedLightRatio: 0.01,
    faceClippedDarkRatio: 0.002,
    faceClippedLightRatio: 0.001,
  },
});
assert.equal(darkClothingPhoto.checks.find(item => item.id === 'exposure').status, 'pass',
  'dark clothing outside the face must not create an exposure warning');

const clippedFacePhoto = evaluatePhotoVisual({
  faceDetectionAvailable: true, faceCount: 1, landmarks, blendshapes,
  pixelMetrics: { ...pixels, faceClippedDarkRatio: 0.09, faceClippedLightRatio: 0 },
});
assert.equal(clippedFacePhoto.checks.find(item => item.id === 'exposure').status, 'warning',
  'real clipping inside the face region remains a warning');

const unknownAccessories = buildPhotoAnalysisInsights({
  checks: [
    { id: 'accessories', label: 'Аксессуары', status: 'unknown', detail: 'Модель не смогла надёжно определить наличие аксессуаров.' },
    { id: 'face-visibility', label: 'Видимость лица', status: 'unknown', detail: 'Визуальная сверка требуется вручную.' },
  ],
});
assert.doesNotMatch(unknownAccessories.actions.find(item => item.id === 'accessories').instruction, /Снимите очки/);
assert.match(unknownAccessories.actions.find(item => item.id === 'accessories').instruction, /Проверьте вручную/);
const fourManualItems = buildPhotoAnalysisInsights({ checks: [
  { id: 'face-visibility', label: 'Видимость лица', status: 'unknown' },
  { id: 'accessories', label: 'Аксессуары', status: 'unknown' },
  { id: 'eye-glare', label: 'Блики на глазах', status: 'unknown' },
  { id: 'head-size', label: 'Размер головы', status: 'unknown' },
] });
assert.equal(fourManualItems.unknownCount, 4);
assert.equal(fourManualItems.actions.length, 4,
  'all four prioritized manual-review items are included in the recommendation plan');
const fiveManualItems = buildPhotoAnalysisInsights({ checks: [
  { id: 'face-visibility', label: 'Видимость лица', status: 'unknown' },
  { id: 'accessories', label: 'Аксессуары', status: 'unknown' },
  { id: 'eye-glare', label: 'Блики на глазах', status: 'unknown' },
  { id: 'head-size', label: 'Размер головы', status: 'unknown' },
  { id: 'background', label: 'Фон', status: 'unknown' },
] });
assert.equal(fiveManualItems.unknownCount, 5);
assert.equal(fiveManualItems.actions.length, 5,
  'the recommendation list must never hide manual-review items when there are more than four');
assert.equal(buildPhotoAnalysisInsights({ checks: [{ id: 'ok', status: 'pass' }] }).priority, 'low');
assert.equal(buildPhotoAnalysisInsights({ checks: [] }).priority, 'manual');


const faceShadow = evaluatePhotoVisual({
  faceDetectionAvailable: true, faceCount: 1, landmarks, blendshapes,
  pixelMetrics: { ...pixels, faceBrightness: 62, faceLightDifference: 58 },
});
assert.equal(faceShadow.checks.find(item => item.id === 'face-light').status, 'warning');

// Integration guards for the new single-page composition.
const photoEngineSource = readFileSync(new URL('../app/components/PhotoCheckEngine.jsx', import.meta.url), 'utf8');
const photoSheetSource = readFileSync(new URL('../app/components/PhotoCheckSheet.jsx', import.meta.url), 'utf8');
const photoRouteSource = readFileSync(new URL('../app/photo/page.js', import.meta.url), 'utf8');
const homePageSource = readFileSync(new URL('../app/page.js', import.meta.url), 'utf8');
const homeDashboardSource = readFileSync(new URL('../app/components/ReadinessDashboard.jsx', import.meta.url), 'utf8');
const nativeShellSource = readFileSync(new URL('../app/components/NativeShell.js', import.meta.url), 'utf8');
const singlePageShellCss = readFileSync(new URL('../app/components/single-page-shell.css', import.meta.url), 'utf8');
const photoCreditRouteSource = readFileSync(new URL('../app/api/photo-export-credit/route.js', import.meta.url), 'utf8');
const starsInvoiceRouteSource = readFileSync(new URL('../app/api/telegram/stars/invoice/route.js', import.meta.url), 'utf8');
const starsWebhookSource = readFileSync(new URL('../app/api/telegram/stars/webhook/route.js', import.meta.url), 'utf8');
const splashSource = readFileSync(new URL('../app/components/SplashOnboarding.jsx', import.meta.url), 'utf8');

assert.match(photoEngineSource, /function loadPhotoChecker\(\)[\s\S]{0,280}import\(['"]\.\.\/\.\.\/lib\/photo-checker\.mjs['"]\)/,
  'the large analysis module is lazy-loaded by the reusable photo engine');
assert.match(photoEngineSource, /async function runSmartPhotoAnalysis[\s\S]{0,300}import\(['"]\.\.\/\.\.\/lib\/dv-smart-photo-validator\.mjs['"]\)/,
  'the advanced visual AI model is imported only when a photo analysis runs');
assert.match(photoEngineSource, /async function inspectBrowserPhotoFile[\s\S]{0,280}await loadPhotoChecker\(\)/,
  'the shared inspection pipeline loads the analysis core when an image is selected');
assert.match(photoEngineSource, /inspectBrowserPhotoFile\(file, reportProgress, \{ enableAdvancedModels \}\)/,
  'the sheet uses the existing real browser inspection pipeline');
assert.match(photoEngineSource, /async function inspectPhoto\(file, enableAdvancedModels = photoAdvancedAiEnabled, progressOverride = null\)/,
  'single-photo inspection forwards real progress updates into the sheet');

assert.match(photoEngineSource, /async function claimPhotoProfileSlot\(index = 0\)/,
  'existing plan exports still reserve the correct profile slot');
assert.match(photoEngineSource, /async function exportDvPhoto\(\{ purchaseConfirmed = false, skipProfileSlotClaim = false \} = \{\}\)/,
  'the engine supports both existing plan exports and the paid one-time export');
assert.match(photoEngineSource, /if \(!skipProfileSlotClaim\) \{[\s\S]{0,280}await claimPhotoProfileSlot/,
  'a server-confirmed one-time credit does not claim a recurring plan profile slot');
assert.match(photoEngineSource, /async function downloadDvPhoto\(\{ share = false, blobOverride = null, purchaseConfirmed = false \} = \{\}\)/,
  'the existing delivery path is reused by Photo Check');
assert.match(photoEngineSource, /canvas\.width = 600;[\s\S]{0,80}canvas\.height = 600;/,
  'the prepared image uses the required 600 by 600 canvas');
assert.match(photoEngineSource, /outputBlob\.size > PHOTO_MAX_BYTES/,
  'the final output is checked against the shared strict 240,000-byte limit');
assert.match(photoEngineSource, /oneTimeExport = Boolean\(purchaseConfirmed && skipProfileSlotClaim\)/,
  'the one-time purchase is kept separate from normal plan entitlements');
assert.match(photoEngineSource, /<PhotoCheckSheet/,
  'the extracted engine mounts the reusable sheet');
assert.doesNotMatch(photoEngineSource, /className="photo-workspace"|className="photo-dropzone"|className="photo-page-settings"/,
  'the former Photo Workbench UI is not retained inside the new engine host');

assert.match(photoSheetSource, /const MIN_SCAN_MS = 2800/,
  'Photo Check keeps the minimum 2.8-second scanning experience');
assert.match(photoSheetSource, /PAYMENTS_UI_ENABLED = process\.env\.NEXT_PUBLIC_TELEGRAM_STARS_ENABLED === 'true'/,
  'the sheet respects the existing production payment UI gate');
assert.match(photoSheetSource, /productKey: 'photo_export_149'/,
  'the sheet invoices the standalone one-time photo export product');
assert.match(photoSheetSource, /window\.Telegram\.WebApp\.openInvoice/,
  'checkout uses Telegram Stars native invoice UI');
assert.match(photoSheetSource, /action: 'reserve'/,
  'an export credit is reserved before preparation');
assert.match(photoSheetSource, /action: 'consume'/,
  'an export credit is consumed after the prepared JPEG is delivered');
assert.match(photoSheetSource, /action: 'release'/,
  'an undelivered export releases its reservation instead of losing the credit');
assert.match(photoSheetSource, /blob\.type !== 'image\/jpeg' \|\| blob\.size > 240000/,
  'the sheet independently validates output JPEG format and strict size');
assert.match(photoSheetSource, /Ретушь лица и замена фона не выполняются/,
  'the sheet clearly discloses that it does not retouch faces or replace backgrounds');
assert.match(photoSheetSource, /Оплата временно отключена/,
  'the purchase CTA has a clear disabled state while production payments are gated');
assert.match(photoSheetSource, /Разблокировать экспорт · 149 ⭐/,
  'the 149 Stars product label is present when the public payment gate is enabled');
assert.match(photoSheetSource, /role="dialog"/,
  'Photo Check is an accessible modal sheet');

assert.match(photoCreditRouteSource, /reserve_dv_photo_export_credit/,
  'the server API reserves an authoritative one-time credit');
assert.match(photoCreditRouteSource, /consume_dv_photo_export_credit/,
  'the server API consumes the one-time credit through the secure RPC');
assert.match(photoCreditRouteSource, /release_dv_photo_export_credit/,
  'the server API releases an unused reservation');
assert.match(starsInvoiceRouteSource, /productKey === 'photo_export_149'/,
  'the server invoice route recognizes the standalone product');
assert.match(starsWebhookSource, /complete_dv_photo_export_order/,
  'the webhook processes the one-time product separately from plan entitlements');
assert.match(starsWebhookSource, /validate_dv_photo_export_precheckout/,
  'Telegram pre-checkout validates the dedicated photo-export order');

assert.match(homePageSource, /<SplashOnboarding onComplete=/,
  'the app root starts with Splash-Onboarding before showing the readiness dashboard');
assert.match(homePageSource, /PhotoCheckEngine onClose=/,
  'the root dashboard mounts the real Photo Check engine in place');
assert.match(homePageSource, /function openPhotoCheck\(\)/,
  'the dashboard exposes an in-place Photo Check action');
assert.match(homePageSource, /import ReadinessDashboard/,
  'the root renders the new Tailwind readiness dashboard');
assert.match(homeDashboardSource, /data-testid="photo-check-open"/,
  'the new dashboard exposes the Photo Check entry point');
assert.ok(homeDashboardSource.includes('openRoute("/photo")'),
  'the dashboard routes the Photo Check CTA through the live engine');
assert.match(homePageSource, /searchParams\.get\('open'\) !== 'photo-check'/,
  'legacy deep links can open Photo Check after the splash completes');
assert.match(photoRouteSource, /redirect\('\/\?open=photo-check'\)/,
  'the old Photo Workbench route redirects into the new dashboard sheet');

assert.match(nativeShellSource, /hideNavigation = false/,
  'NativeShell supports the navigation-free application shell');
assert.match(nativeShellSource, /single-page-shell/,
  'the root app uses the new single-page content shell');
assert.match(nativeShellSource, /Вернуться на Readiness Dashboard/,
  'secondary workflow routes retain one direct return path to the dashboard');
assert.match(singlePageShellCss, /\.single-page-shell \.mobile-nav/);
assert.match(singlePageShellCss, /\.single-page-shell \.sidebar/);
assert.match(singlePageShellCss, /overflow-y: auto/);
assert.match(splashSource, /DV Navigator/);
assert.match(splashSource, /onComplete/);

console.log('Photo Checker unit and single-page integration checks passed.');
