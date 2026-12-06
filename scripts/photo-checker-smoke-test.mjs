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

// Integration guards ensure single-photo and family-photo mode do not drift
// into separate file sniffing or analysis pipelines again.
const photoPageSource = readFileSync(new URL('../app/photo/page.js', import.meta.url), 'utf8');
const photoCheckSheetSource = readFileSync(new URL('../app/components/PhotoCheckSheet.jsx', import.meta.url), 'utf8');
// Keep the expensive MediaPipe/accessory validator out of the initial photo-route bundle.
assert.match(photoPageSource, /import\(['"]\.\.\/\.\.\/lib\/dv-smart-photo-validator\.mjs['"]\)/,
  'advanced photo AI is loaded only when a photo analysis is requested');
assert.match(photoPageSource, /import\(['"]\.\.\/\.\.\/lib\/photo-checker\.mjs['"]\)/,
  'the large photo analysis core is loaded only when a photo inspector runs');
assert.doesNotMatch(photoPageSource, /from ['"]\.\.\/\.\.\/lib\/photo-checker\.mjs['"]/,
  'the photo route does not statically import the heavy analysis module');
assert.match(photoPageSource, /from ['"]\.\.\/\.\.\/lib\/photo-requirements\.mjs['"]/,
  'the photo route statically loads only lightweight requirement metadata');
assert.match(photoPageSource, /await loadPhotoChecker\(\)/,
  'both source and prepared-photo inspection load the core before using it');
const photoRequirementsSource = readFileSync(new URL('../lib/photo-requirements.mjs', import.meta.url), 'utf8');
const photoJpegExportSource = readFileSync(new URL('../lib/photo-jpeg-export.mjs', import.meta.url), 'utf8');
assert.match(photoJpegExportSource, /from ['"]\.\/photo-requirements\.mjs['"]/,
  'JPEG export depends only on light requirement constants, not the photo analyzer');
assert.match(photoRequirementsSource, /PHOTO_MAX_BYTES = 240_000/);
assert.match(photoRequirementsSource, /PHOTO_MIN_BYTES = Math\.ceil\(\(600 \* 600 \* 3\) \/ 20\)/);
assert.doesNotMatch(photoPageSource, /import\s*\{\s*analyzeDvSmartPhoto\s*\}\s*from/,
  'the advanced photo AI validator is not statically bundled with the photo page');
const photoDesignSource = readFileSync(new URL('../app/photo/photo-workbench.css', import.meta.url), 'utf8');
const sharedDesignSystemSource = readFileSync(new URL('../app/design-system.css', import.meta.url), 'utf8');
const purchasePanelSource = readFileSync(new URL('../app/components/QuickPurchasePanel.js', import.meta.url), 'utf8');
const nativeShellSource = readFileSync(new URL('../app/components/NativeShell.js', import.meta.url), 'utf8');
const smartPhotoValidatorSource = readFileSync(new URL('../lib/dv-smart-photo-validator.mjs', import.meta.url), 'utf8');
assert.equal((photoPageSource.match(/inspectBrowserPhotoFile\(file(?:,|\))/g) || []).length, 5,
  'single upload, family batch, family append, and direct photo replacement use the same inspection pipeline');
assert.doesNotMatch(photoPageSource, /hasJpegName|nameLooksJpeg/,
  'file extensions must not determine whether bytes are JPEG');
assert.match(photoPageSource, /getPhotoFileAssessment\(\{/);
assert.match(photoPageSource, /getPhotoResultStatus\(/);
assert.ok(photoPageSource.includes('multiple disabled={photoBatchBusy || familyExportBusy || photoBatchResults.length >= maxPhotoBatchSize}'),
  'family uploads stay within the active plan capacity and lock while processing');
assert.match(photoPageSource, /maxPhotoBatchSize = isTelegramMiniApp && currentPlanId === 'agency_pack_25'/,
  'Agency uses purchased capacity while Family remains limited to eight photos');
assert.match(photoPageSource, /: 8;/,
  'non-Agency family photo limits remain at eight');
assert.match(photoPageSource, /async function appendFamilyPhotos/);
assert.match(photoPageSource, /selectedFiles\.slice\(0, availableSlots\)/,
  'adding a family participant preserves existing results and respects the active plan capacity');
assert.match(photoPageSource, /photoBatchCancelRef\.current = true/,
  'family analysis can be stopped after the current file');
assert.match(photoPageSource, /async function replaceFamilyPhoto\(index,file\)[\s\S]{0,350}inspectBrowserPhotoFile\(file/,
  'replacing a family image automatically runs the shared inspection pipeline again');
assert.doesNotMatch(photoPageSource, /photoExportDownloadAllowed|canDownloadPhotoExport/,
  'the single-photo JPEG download is not locked behind a second manual checklist');
assert.doesNotMatch(photoPageSource, /Ручная сверка итогового файла/,
  'the prepared single-photo card does not repeat the preview checklist');
assert.doesNotMatch(photoPageSource, /photoExportAudit\?\.checks/,
  'the prepared JPEG card does not render a duplicate long audit list');
assert.match(photoPageSource, /photo-page-settings/,
  'photo settings live in the page heading');
assert.match(photoPageSource, /photo-settings-ai-dot/,
  'the page-level settings control shows when advanced AI analysis is disabled');
assert.doesNotMatch(photoPageSource, /photoMeta && photoMode === 'single' && photoVisualReport/,
  'the settings control is not hidden in family mode or before/after upload');
assert.doesNotMatch(photoPageSource, /photo-trust-stack/,
  'privacy and AI settings are not duplicated below the photo workflow');
assert.doesNotMatch(photoPageSource, /photo-family-results-heading|photo-family-dashboard-toolbar|СЕМЕЙНАЯ ПРОВЕРКА|СВОДКА СЕМЬИ/,
  'the family results do not repeat the title or use uppercase micro-headings');
assert.match(photoPageSource, /photo-family-overview-stats[\s\S]{0,700}photo-family-prepare-cta/,
  'the family archive action is placed inside the family summary card');
assert.doesNotMatch(photoPageSource, /Проверка завершена: /,
  'the completed family queue does not add a redundant completion line');
assert.match(photoPageSource, /photo-export-result-card/,
  'the final JPEG uses the compact prepared-file card');
assert.match(photoPageSource, /photo-export-audit-disclosure/,
  'technical JPEG details stay behind one collapsed disclosure');
assert.match(photoPageSource, /Сохранить JPEG/,
  'the prepared JPEG can be saved directly');
assert.match(photoPageSource, /Отправить себе в Telegram/,
  'the prepared JPEG offers native file sharing');
assert.match(photoPageSource, /photoExportRunRef\.current/,
  'export generation is guarded against concurrent clicks');
assert.match(photoPageSource, /navigator\.share\(\{[\s\S]{0,180}files: \[file\]/,
  'the Telegram handoff uses the native file-sharing surface when available');
assert.match(photoPageSource, /const isMobileDevice = \['ios', 'android'\]/,
  'mobile Telegram and browser clients use a native save path instead of navigating to a blob URL');
assert.match(photoPageSource, /if \(canShareFiles && \(share \|\| isMobileDevice\)\)[\s\S]{0,260}await navigator\.share/,
  'the Save JPEG action hands the prepared file directly to the native mobile share/save sheet');
assert.match(photoPageSource, /if \(isMobileDevice\)[\s\S]{0,240}Системное меню сохранения недоступно в этом WebView/,
  'unsupported mobile WebViews never fall back to opening the blob URL as a page');
assert.match(photoPageSource, /singlePhotoFileRef/,
  'the single-photo file remains available for an explicit re-analysis');
assert.match(photoPageSource, /async function inspectPhoto\(file, enableAdvancedModels = photoAdvancedAiEnabled, progressOverride = null\)/,
  'single-photo inspection accepts the newly selected consent state immediately');
assert.match(photoPageSource, /async function inspectPhotoBatch\(files, enableAdvancedModels = photoAdvancedAiEnabled, preserveFamilyMetadata = false\)/,
  'family-photo inspection accepts the newly selected consent state immediately');
assert.match(photoPageSource, /function handleAdvancedAiChange\([\s\S]*inspectPhoto\(singlePhotoFileRef\.current, enableAdvancedModels\)/,
  'changing MediaPipe consent after upload re-runs the current single photo');
assert.match(photoPageSource, /function resetPhotoCheck\(\) \{[\s\S]*singlePhotoFileRef\.current = null;[\s\S]*photoBatchFilesRef\.current = \[\];/,
  'resetting the checker releases retained single and family photo references');
assert.match(photoPageSource, /inspectPhotoBatch\(familyFiles, enableAdvancedModels, true\)/,
  'changing MediaPipe consent after a family batch re-runs every photo and preserves participant labels');
assert.match(photoPageSource, /disabled=\{photoInspectionBusy \|\| photoBatchBusy\}/,
  'consent cannot change midway through an active photo analysis');
assert.match(photoPageSource, /photoAnalysisInsights\?\.actions\?\.\[0\]/,
  'the compact result screen elevates the highest-priority action while full diagnostics remain expandable');
assert.doesNotMatch(photoPageSource, /photoAnalysisInsights(?:\?\.|\.)actions\?\.slice\(/,
  'the UI must not truncate the manual-review action list');

assert.match(photoPageSource, /const \[photoMode, setPhotoMode\] = useState\('single'\)/,
  'the Photo Checker has an explicit single-person and family entry mode');
assert.match(photoPageSource, /<h2>Проверка фото/,
  'the Photo Checker heading is localized for the Russian audience');
assert.match(photoPageSource, /photo-mode-switch/,
  'single and family upload paths are separated by a compact mode selector');
assert.match(photoPageSource, /photo-upload-hero/,
  'the primary upload action is presented as the hero of the initial screen');
assert.match(photoPageSource, /Конфиденциальность обработки/,
  'the shared settings sheet explains the actual local processing path');
assert.match(photoPageSource, /jsDelivr и Google Cloud Storage/,
  'the expanded privacy disclosure names the external model providers');
assert.match(photoPageSource, /role="switch" aria-label="Расширенный AI-анализ"/,
  'the optional MediaPipe consent is presented as an accessible native switch');
assert.match(photoPageSource, /apple-family-person-details/,
  'family results use a compact participant list with full details expanded on demand');
assert.match(photoPageSource, /termsBeforeButton/,
  'the family purchase flow places legal consent immediately before the purchase action');
assert.match(photoPageSource, /Разовая оплата · без автопродления/,
  'the family offer explains the one-time 30-day access period');
assert.match(purchasePanelSource, /termsBeforeProducts && termsControl/,
  'the shared purchase panel supports terms-first checkout ordering');
assert.match(purchasePanelSource, /telegramContextChecked && !isTelegramContext/,
  'the open-Telegram hint is shown only outside Telegram Mini Apps');
assert.match(purchasePanelSource, /Для оплаты откройте мини-приложение через меню бота в Telegram/,
  'browser guidance explains that payment requires launching the bot Mini App');
assert.match(purchasePanelSource, /termsBeforeButton && index === 0 && termsControl/,
  'family consent is positioned directly above the payment button');
assert.match(purchasePanelSource, /HapticFeedback\?\.notificationOccurred\?\.\('warning'\)/,
  'missing payment consent receives Telegram warning haptics');
assert.match(purchasePanelSource, /disabled=\{!telegramContextChecked \|\| !isTelegramContext \|\| !session/,
  'Telegram Stars checkout stays disabled until a verified Mini App context is available');
assert.match(purchasePanelSource, /Для оплаты откройте мини-приложение через меню бота в Telegram/,
  'checkout explains how to open the actual bot Mini App when accessed from an embedded browser');

assert.match(photoPageSource, /photo-settings-sheet-content/,
  'the unified settings sheet contains the photo processing controls and reference links');
assert.match(photoPageSource, /className="photo-result-ai-setting"[\s\S]{0,240}Расширенный AI-анализ/,
  'the advanced AI toggle appears first in the unified settings sheet');
assert.match(photoPageSource, /Конфиденциальность обработки[\s\S]{0,300}Файл изображения не отправляется/,
  'privacy details clearly explain on-device image processing');
assert.match(photoPageSource, /Требования и шаблон Госдепартамента/,
  'official photo requirements remain available in the same settings sheet');
assert.match(photoPageSource, /function formatPhotoVerificationDate\(value\)/,
  'verification dates are localized for Russian UI without changing the source snapshot');
assert.equal((photoPageSource.match(/formatPhotoVerificationDate\(PHOTO_DV_REQUIREMENTS\.verifiedOn\)/g) || []).length, 3,
  'both visible verification dates use the localized date format');
assert.match(photoPageSource, /const \[photoAdvancedAiEnabled, setPhotoAdvancedAiEnabled\] = useState\(true\)/,
  'advanced AI starts enabled by default for every user without a hydration mismatch');
assert.match(photoPageSource, /window\.localStorage\.getItem\(PHOTO_ADVANCED_AI_PREFERENCE_STORAGE_KEY\) === 'disabled'[\s\S]{0,100}setPhotoAdvancedAiEnabled\(false\)/,
  'only a user who manually disabled advanced AI keeps it off on that device');
assert.match(photoPageSource, /async function inspectBrowserPhotoFile\(file, onProgress = \(\) => \{\}, \{ enableAdvancedModels = true \} = \{\}\)/,
  'single and family uploads start with advanced models enabled');
assert.match(smartPhotoValidatorSource, /enableAdvancedModels = true/,
  'the shared photo analysis engine enables advanced models when no preference is supplied');
assert.doesNotMatch(photoPageSource, /согласие на отправку технических метрик|MediaPipe consent/,
  'the advanced AI toggle is a processing preference, not a false consent gate');
assert.match(photoDesignSource, /\.photo-page-settings \.photo-result-settings-panel > \.photo-result-ai-setting[\s\S]{0,120}min-height:64px/,
  'the AI switch is a clearly separated first row in the shared settings sheet');
assert.match(photoDesignSource, /\.native-app-shell \.photo-workspace \.wizard-step-container\s*\{\s*padding-bottom: 0 !important;/,
  'the Photo Checker does not inherit the generic 90px wizard gap');
assert.match(sharedDesignSystemSource, /mobile-nav button small,[\s\S]{0,600}opacity: 1 !important/,
  'all five mobile navigation captions remain visible');
assert.match(photoDesignSource, /content-wrap\.has-fixed-action-bar:has\(\.photo-workspace\)[\s\S]{0,180}padding-bottom: calc\(96px \+ env\(safe-area-inset-bottom\)\)/,
  'photo upload content clears the floating tab bar and safe area');
assert.match(sharedDesignSystemSource, /body::after\s*\{[\s\S]{0,500}z-index: 40[\s\S]{0,120}pointer-events: none[\s\S]{0,240}linear-gradient/,
  'a non-interactive fixed canvas fade protects the floating dock from content bleed');
assert.match(photoDesignSource, /quick-purchase-button:disabled,[\s\S]{0,500}opacity: 1 !important[\s\S]{0,260}-webkit-text-fill-color: #007AFF !important/,
  'disabled family checkout buttons retain fully opaque readable text');
assert.match(photoDesignSource, /html\[data-dv-theme="dark"\] \.photo-family-hero \.quick-purchase-button:disabled[\s\S]{0,220}rgba\(10, 132, 255, \.18\)/,
  'the family checkout has a distinct high-visibility OLED disabled state');
assert.match(photoDesignSource, /\.photo-page-settings \.photo-result-settings-panel > details > summary\s*\{[\s\S]{0,180}min-height:50px/,
  'privacy and requirements remain grouped as disclosure rows in the shared settings sheet');
assert.match(photoDesignSource, /\.photo-family-hero \.quick-purchase-product-copy\s*\{[\s\S]{0,100}padding-left: 1px/,
  'the family tariff heading has a one-pixel optical inset to prevent clipping');

assert.match(photoPageSource, /apple-photo-result-screen/,
  'single-photo results use the Apple Photos experience');
assert.match(photoPageSource, /apple-family-results/,
  'family results use the shared Apple Photos visual system');
assert.match(photoPageSource, /apple-photo-export-success/,
  'the prepared JPEG panel joins the new visual system');
assert.ok(photoDesignSource.includes(".apple-photo-result-screen .photo-result-preview-card") && /order:2/.test(photoDesignSource),
  'the photo preview is prioritized ahead of the recommendation list');

assert.ok(photoDesignSource.includes(".photo-export-result-card") && photoDesignSource.includes(".photo-export-audit-disclosure"),
  'the compact prepared JPEG card presents the technical audit only on demand');
assert.ok(photoDesignSource.includes(".photo-page-settings .photo-result-settings-panel") && photoDesignSource.includes("bottom:0!important") && photoDesignSource.includes("width:100%!important"),
  'single-photo settings open as a full-width bottom sheet');
assert.ok(photoDesignSource.includes("rgba(28,28,30,.92)") && photoDesignSource.includes(".photo-result-sticky-action-bar.is-export-ready"),
  'the prepared-photo action bar stays opaque in dark mode and fits three actions');
assert.ok(photoDesignSource.includes(".apple-photo-result-screen .photo-result-guidance") && /order:3/.test(photoDesignSource),
  'the recommendation list follows the photo preview');

assert.match(photoPageSource, /photo-result-overview/,
  'the results screen starts with a clear human-readable status summary');
assert.match(photoPageSource, /photo-result-guidance/,
  'the results screen presents the next steps before technical details');
assert.match(photoPageSource, /photo-result-full-report/,
  'technical and detailed AI diagnostics are hidden in a collapsed report');
assert.match(photoPageSource, /photo-crop-workbench--disclosure/,
  'advanced crop controls are collapsed until requested');

assert.match(photoPageSource, /async function inspectPreparedPhotoBlob\(blob, \{ fileName = '', enableAdvancedModels = true \}/,
  'the final JPEG receives advanced AI analysis by default unless the user manually switches it off');
assert.doesNotMatch(photoPageSource.slice(photoPageSource.indexOf('async function createPreparedFamilyPhoto'), photoPageSource.indexOf('async function downloadDvPhoto')),
  /inspectPreparedPhotoBlob/,
  'family JPEG export does not repeat the original AI analysis');
assert.match(photoPageSource, /inspectPreparedPhotoBlob\(outputBlob, \{[\s\S]{0,180}enableAdvancedModels: photoAdvancedAiEnabled/,
  'single final JPEG audit reuses the current explicit MediaPipe consent');
assert.match(photoPageSource, /analysisMode: outputAnalysis\.analysisMode/,
  'the final single-photo report records which analysis mode actually ran');
assert.match(photoPageSource, /finalAnalysisMode: 'source-ai-reused'/,
  'family JPEG export keeps the AI result from the source photo instead of rerunning it');
assert.match(photoPageSource, /decodedWidth !== 600 \|\| outputAnalysis\.decodedHeight !== 600/,
  'the final single-photo audit verifies decoded output dimensions rather than assuming the canvas size');
const familyPhotoExportStart = photoPageSource.indexOf('async function createPreparedFamilyPhoto(index, item)');
const familyPhotoExportEnd = photoPageSource.indexOf('async function downloadDvPhoto', familyPhotoExportStart);
const familyPhotoExportSource = familyPhotoExportStart >= 0 && familyPhotoExportEnd > familyPhotoExportStart
  ? photoPageSource.slice(familyPhotoExportStart, familyPhotoExportEnd)
  : '';
assert.ok(familyPhotoExportSource.includes('createDvJpegBlob(canvas)')
  && !familyPhotoExportSource.includes('canvas.toBlob('),
  'family JPEG export uses the shared bounded-quality encoder rather than stopping at the 240 kB ceiling');
assert.ok(familyPhotoExportSource.includes('evaluatePhotoMetadata({')
  && familyPhotoExportSource.includes('finalTechnicalReport: technicalReport')
  && familyPhotoExportSource.includes('finalVisualReport: null'),
  'family JPEG export performs a technical validation while reusing the source visual report');
assert.doesNotMatch(familyPhotoExportSource, /warningCount|familyManualChecks|finalAnalysis\.visualReport|inspectPreparedPhotoBlob/,
  'AI findings and manual review never block or trigger a second family JPEG export audit');
assert.ok(photoPageSource.includes('Скачать все фото семьи (ZIP)'),
  'family ZIP download stays available regardless of AI warnings');

assert.doesNotMatch(photoPageSource, /photoExportInsights\.actions\.map\(action/,
  'single-photo prepared results do not duplicate visual guidance already shown before export');
assert.match(photoPageSource, /photoExportMeta\.technicalReport\?\.checks/,
  'the prepared single-photo card shows the four concrete technical JPEG checks');
assert.match(photoPageSource, /photo-export-audit-disclosure/,
  'the prepared single-photo technical audit is collapsed until requested');
assert.doesNotMatch(photoPageSource, /photo-family-automated-checks/,
  'family technical checks are consolidated into one collapsed AI report');
assert.match(photoPageSource, /PHOTO_ANALYSIS_MAX_DIMENSION = 2400/,
  'high-resolution uploads are reduced for model inference while the original remains available for export');
assert.match(photoPageSource, /analysisResolution/,
  'the selected model input resolution is surfaced for diagnostics');
assert.match(photoPageSource, /getPreparedPhotoCropMetrics\(outputAnalysis\.visualReport\)/,
  'the final single JPEG is measured from its own decoded output, not only from the source photo');
assert.doesNotMatch(photoPageSource.slice(photoPageSource.indexOf('async function createPreparedFamilyPhoto'), photoPageSource.indexOf('async function downloadDvPhoto')),
  /getPreparedPhotoCropMetrics|inspectPreparedPhotoBlob/,
  'family JPEG downloads reuse the source photo analysis instead of rerunning AI on the exported file');
assert.match(photoPageSource, /PHOTO_DV_REQUIREMENTS\.version/,
  'the UI shows the versioned official DV rules used for the audit');
assert.match(photoPageSource, /getContextAttributes\?\.\(\)\?\.colorSpace/,
  'the export reports actual canvas color-space evidence instead of assuming sRGB');
assert.doesNotMatch(photoPageSource, /getUserMedia|capture="user"/,
  'live camera capture guidance remains outside this implementation scope');

assert.match(photoPageSource, /className="bottom-action-bar(?: photo-result-sticky-action-bar)?"/,
  'the standard bottom action bar remains unchanged');
assert.doesNotMatch(photoPageSource, /is-replace-only/,
  'Photo Checker must not apply a special replace-only bottom-bar layout');
assert.match(photoPageSource, /photo-result-guidance photo-result-checklist/,
  'manual visual review stays on the source-photo preview stage before export');
assert.doesNotMatch(photoPageSource, /Ручная сверка итогового файла/,
  'the prepared JPEG does not repeat the preview-stage manual checklist');
assert.doesNotMatch(photoPageSource, /photoExportMeta\.(?:downloadAllowed|finalStatus|checks|passedCount|warningCount|unknownCount)/,
  'the UI must always derive export status from current manual-check state');

const glareWarning = evaluatePhotoVisual({
  faceDetectionAvailable: true,
  faceCount: 1,
  landmarks: eyeLandmarks,
  blendshapes,
  pixelMetrics: { ...pixels, eyeGlare: detectedGlare },
});
assert.equal(glareWarning.checks.find(item => item.id === 'eye-glare').status, 'warning');
assert.equal(buildPhotoAnalysisInsights(glareWarning).priority, 'high');
assert.ok(buildPhotoAnalysisInsights(glareWarning).actions.some(item => item.id === 'eye-glare'));

// Balanced light must not be rejected solely because average face luminance is
// naturally low or high. Synthetic fixtures cover the decision boundary only.
for (const [label, faceBrightness] of [
  ['low face luminance', 48],
  ['medium face luminance', 128],
  ['high face luminance', 232],
]) {
  const balancedFace = evaluatePhotoVisual({
    faceDetectionAvailable: true,
    faceCount: 1,
    landmarks,
    blendshapes,
    pixelMetrics: { ...pixels, faceBrightness, faceLightDifference: 18 },
  });
  assert.equal(
    balancedFace.checks.find(item => item.id === 'face-light').status,
    'pass',
    label + ' with balanced left/right light remains acceptable'
  );
}
const unevenFace = evaluatePhotoVisual({
  faceDetectionAvailable: true,
  faceCount: 1,
  landmarks,
  blendshapes,
  pixelMetrics: { ...pixels, faceBrightness: 48, faceLightDifference: 58 },
});
assert.equal(unevenFace.checks.find(item => item.id === 'face-light').status, 'warning', 'uneven light is still flagged regardless of average face luminance');

console.log('All Photo Checker tests passed.');

assert.match(photoPageSource, /photo-crop-image-layer/,
  'the photo and landmark SVG must share one zoom transform to stay aligned');
assert.match(photoPageSource, /photo-guide-eye-zone/,
  'the composition guide must show the official eye-height band');
assert.match(photoPageSource, /photo-landmark-legend/,
  'the overlay must explain each guide to the user');
assert.match(photoPageSource, /Квадрат, который будет подготовлен для анкеты DV/,
  'the result screen explains that the preview is the exact square photo prepared for DV');
assert.match(photoPageSource, /getAdjustedPhotoCropPlan\(baseCrop/,
  'the JPEG export uses the same crop adjustment helper as the live preview');
assert.match(photoPageSource, /photoGuideVisibility\.eye[\s\S]*photoGuideVisibility\.center[\s\S]*photoGuideVisibility\.head/,
  'eye, centre and head guides can be toggled independently');
assert.match(photoPageSource, /Автокадрирование/,
  'the editor exposes a one-tap auto-alignment action');
assert.match(photoPageSource, /getPhotoCropMetrics/,
  'live crop measurements are calculated from the active square crop');
assert.match(photoPageSource, /measurements\.landmarkQuality/,
  'the UI must disclose geometric landmark quality');
const photoStylesSource = readFileSync(new URL('../app/photo/photo-workbench.css', import.meta.url), 'utf8');
const photoDesignSystemSource = readFileSync(new URL('../app/photo/photo-workbench.css', import.meta.url), 'utf8');
const familyPhotoStylesSource = readFileSync(new URL('../app/photo/family-photo.css', import.meta.url), 'utf8');
const globalStylesSource = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
assert.match(photoPageSource, /import '\.\/photo-workbench\.css'/, 'Photo route imports its dedicated stylesheet');
assert.doesNotMatch(globalStylesSource + sharedDesignSystemSource, /\.photo-dropzone\s*\{|\.apple-photo-result-screen\s*\{/, 'Photo-only rules must not be shipped in the shared global stylesheets');

const globalProviderSource = readFileSync(new URL('../app/GlobalProvider.js', import.meta.url), 'utf8');

assert.ok(photoDesignSystemSource.includes('.photo-mode-switch') && photoDesignSystemSource.includes('.photo-upload-hero'),
  'the entry screen has dedicated responsive Apple-inspired styles');
assert.match(photoPageSource, /apple-photo-result-screen/,
  'single-photo results activate the Apple Photos layout');
assert.ok(
  photoDesignSystemSource.includes('.apple-photo-result-screen .photo-result-preview-card')
    && photoDesignSystemSource.includes('.apple-photo-result-screen .photo-result-guidance')
    && /order:2/.test(photoDesignSystemSource)
    && /order:3/.test(photoDesignSystemSource),
  'the Apple Photos layout places the main photo before corrective guidance'
);
assert.match(photoPageSource, /photo-result-preview-heading/,
  'the preview has a plain-language heading and explains the original versus DV crop');
assert.match(photoPageSource, /!photoPurchaseInView && <button className="btn-primary" type="button" onClick=\{\(\) => setPhotoQuickSheetOpen\(true\)\}/,
  'the sticky action opens the new Photo Check Sheet directly instead of scrolling to the retired purchase card');
assert.ok(photoPageSource.includes('const reportVisual = finalAuditAvailable')
  && photoPageSource.includes('const reportChecks = Array.isArray(reportVisual.checks)')
  && photoPageSource.includes('const issueChecks = reportChecks'),
  'family next steps use the final JPEG audit after the output has been prepared');
assert.match(photoPageSource, /photo-family-preview-heading/,
  'family photo comparisons have a readable title and explanation');
assert.match(photoPageSource, /photo-family-prepare-action/,
  'the JPEG preparation action remains available even when a participant already has a prepared file');
assert.match(photoDesignSystemSource, /\.photo-result-action-copy strong\s*\{[\s\S]{0,180}font-size:\s*15px/,
  'single-photo corrective action titles use comfortably readable text');
assert.match(photoDesignSystemSource, /\.photo-result-overview-copy p\s*\{[\s\S]{0,180}font-size:\s*15px/,
  'single-photo result summaries use a readable body size');
assert.match(photoDesignSystemSource, /\.photo-family-name-input[\s\S]{0,180}font-size:16px/,
  'family member name inputs are comfortably readable on mobile');
assert.match(photoDesignSystemSource, /\.photo-family-action-copy small\s*\{[\s\S]{0,180}font-size:\s*13px/,
  'family corrective descriptions use a readable text size');
assert.match(photoDesignSystemSource, /@media\(max-width:380px\)[\s\S]*photo-family-result-card/,
  'family cards have a dedicated narrow-phone layout');

assert.match(photoStylesSource, /\.photo-crop-image-layer[\s\S]*transform-origin:center center/,
  'the image and landmark layer must scale as a single surface');
assert.match(photoStylesSource, /\.photo-guide-eye-zone/,
  'the official eye-position range must be visible in the overlay');
assert.match(photoPageSource, /\[photoPreviewMode, setPhotoPreviewMode\] = useState\('original'\)/,
  'the original photo is the default preview after upload');
assert.match(photoPageSource, /photo-original-stage/,
  'the original image preview preserves its natural aspect ratio');
assert.match(photoPageSource, /photo-preview-mode-toggle/,
  'the user can switch between the original and final square crop');
assert.match(photoPageSource, /photo-disclosure photo-technical-details/,
  'technical checks are collapsed by default');
assert.match(photoPageSource, /photo-disclosure photo-source-measurements/,
  'source-image measurements are collapsed by default');
assert.match(photoPageSource, /photo-disclosure photo-crop-metrics-disclosure/,
  'final crop metrics are collapsed by default');
assert.match(photoPageSource, /photo-disclosure photo-report-ai-recommendations/,
  'AI recommendations remain available in the detailed report');
assert.doesNotMatch(photoPageSource, /photo-disclosure photo-ai-details/,
  'the detailed report does not duplicate the automated checks shown above');
assert.match(photoStylesSource, /\.photo-crop-guide-layer \.photo-guide-eye-zone[^\n]*background:transparent/,
  'the eye-height guide must not render as a filled horizontal banner');
assert.match(photoStylesSource, /\.photo-disclosure>summary/,
  'collapsed report sections must have clear tap targets');
assert.match(photoStylesSource, /\.photo-preview-wrap\s*\{\s*display:\s*block;/,
  'the single-photo preview wrapper must override the legacy thumbnail grid layout');
assert.match(photoPageSource, /photoPreviewMode === 'crop' \? 'is-draggable' : 'is-original'/,
  'only the square crop preview should enable image dragging');
assert.match(photoStylesSource, /\.photo-preview-wrap\.is-original[^\n]*touch-action:pan-y/,
  'scrolling remains enabled over the original photo preview');

assert.match(photoPageSource, /photoCropShift/);
assert.match(photoPageSource, /onPointerMove/);
assert.match(photoPageSource, /photo-family-manual-review/);
assert.ok(photoPageSource.includes('Скачать все фото семьи (ZIP)'),
  'the family summary always exposes a clear ZIP download action');
assert.match(photoPageSource, /Подготовить и скачать фото/,
  'each participant can generate and download an individual JPEG in one action');
assert.ok(photoPageSource.includes('async function downloadFamilyPhoto(index)'),
  'each participant has an individual download handler');
assert.ok(photoPageSource.includes('async function createPreparedFamilyPhoto(index, item)'),
  'individual and ZIP downloads share the same JPEG preparation path');
assert.match(photoPageSource, /replaceFamilyPhoto/);
assert.match(photoPageSource, /removeFamilyPhoto/);


assert.match(photoPageSource, /В обработанных фото явных замечаний не найдено/,
  'the live family summary never implies that unprocessed files have already been checked');
assert.match(photoPageSource, /item\.finalBlob[\s\S]{0,260}getPhotoResultStatus\(/,
  'the family aggregate summary is derived from final JPEG audits after preparation');
assert.match(photoPageSource, /photo-family-overview/,
  'family results start with a clear aggregate status summary');
assert.match(photoPageSource, /photo-family-member-overview/,
  'each family member has a human-readable result summary');
assert.match(photoPageSource, /photo-family-preview-grid/,
  'source and prepared family photos receive a visible preview');
assert.match(familyPhotoStylesSource, /grid-template-columns: minmax\(0, 1fr\) !important[\s\S]{0,180}max-width: 320px !important/,
  'the participant photo preview occupies one centered full-width column rather than half of a two-column grid');
assert.match(familyPhotoStylesSource, /\.apple-family-results \.photo-family-member-preview[\s\S]{0,180}width: 100% !important/,
  'the preview figure stretches to the full width of its centered 320px column');
assert.match(photoPageSource, /photo-family-next-steps/,
  'family results surface actionable warnings before technical details');
assert.match(photoPageSource, /reportChecks\.filter\(check => check\.status === 'warning'/,
  'the participant recommendation list contains only real AI warnings, not unknown/informational checks');
assert.doesNotMatch(photoPageSource, /Масштаб и положение кадра/,
  'the precision control does not concatenate a duplicate subtitle beside its title');
assert.match(photoPageSource, /AI выявил замечание\. Краткая рекомендация приведена ниже\./,
  'the status panel avoids repeating raw pose metrics that are explained in the AI warning row');
assert.match(photoPageSource, /<details className="photo-family-full-report"/,
  'full family diagnostics are collapsed by default');
assert.match(photoPageSource, /Подробный отчёт AI \+/,
  'raw AI diagnostics live behind one explicitly expandable report');
assert.match(photoPageSource, /check\.id !== 'eye-sharpness'/,
  'uncalibrated eye sharpness indices do not appear in the visible recommendation list');
assert.match(photoPageSource, /Визуальная сверка кадра/,
  'the manual family checklist is phrased for the frame currently being reviewed');
assert.match(photoPageSource, /Например, Анна"/,
  'the family member name placeholder stays short and visible');
assert.match(photoPageSource, /photo-family-precision-panel/,
  'family participants can precisely adjust crop zoom and position');
assert.match(photoPageSource, /getAdjustedPhotoCropPlan\(basePlan,[\s\S]{0,180}adjustment\.shift/,
  'the same participant crop adjustment is used for JPEG preparation');
assert.match(photoPageSource, /updateFamilyCropAdjustment/,
  'editing crop values invalidates an outdated prepared JPEG and saves new crop settings');
assert.match(photoPageSource, /apple-family-sheet-title/,
  'the member role and name stay visible inside the sticky sheet header');
assert.match(familyPhotoStylesSource, /top: max\(12px, env\(safe-area-inset-top\)\)/,
  'the participant sheet stays below the Telegram viewport top boundary');
assert.match(photoPageSource, /className="photo-family-danger-action"/,
  'the participant destructive action remains available in every review state');
assert.match(photoPageSource, /getPhotoResultActionPresentation\(\{ id: check\.id/,
  'family AI warnings and unknowns use the same human-readable action copy as single-photo results');
assert.match(photoPageSource, /photo-family-manual-review/,
  'manual verification remains available before and after JPEG preparation');
assert.doesNotMatch(photoPageSource, /Повторить проверку/,
  'the redundant manual retry action is removed because replacement and AI-setting changes trigger re-analysis');
assert.doesNotMatch(photoPageSource, /Сохранить изменения/,
  'participant name, role and checklist edits are retained without a separate save action');
assert.match(photoPageSource, /photo-family-replace/,
  'the replacement action remains visible for all participant review statuses');
assert.ok(photoPageSource.includes('Скачать все фото семьи (ZIP)'),
  'family export remains available after each member review');
const familyFileSaveStart = photoPageSource.indexOf('async function saveFamilyFileBlob(blob, fileName, title, shareText)');
const familyFileSaveEnd = photoPageSource.indexOf(String.fromCharCode(10) + '}', familyFileSaveStart);
const familyFileSaveSource = familyFileSaveStart >= 0 && familyFileSaveEnd > familyFileSaveStart
  ? photoPageSource.slice(familyFileSaveStart, familyFileSaveEnd)
  : '';
assert.ok(
  familyFileSaveSource.includes('navigator.share({ files: [file], title, text: shareText })')
    && familyFileSaveSource.includes('navigator.canShare({ files: [file] })')
    && familyFileSaveSource.includes('link.download = fileName')
    && photoPageSource.includes('saveFamilyArchiveBlob(archive)')
    && photoPageSource.includes('saveFamilyFileBlob('),
  'individual JPEGs and ZIPs use native mobile sharing with a browser-download fallback'
);


assert.ok(
  photoPageSource.includes('function getFamilyDefaultRole(index)')
    && photoPageSource.includes("return index === 0 ? 'Заявитель' : index === 1 ? 'Супруг / Супруга' : 'Ребёнок';"),
  'family roles are assigned in applicant, spouse, then child order'
);
assert.ok(
  photoPageSource.includes("const overallStatus = !inspection.image")
    && photoPageSource.includes("? 'technical-warning'")
    && photoPageSource.includes("technicalStatus: 'pass',"),
  'source format and dimensions cannot trigger a file-error status before JPEG export'
);
assert.ok(photoPageSource.includes('sourceTechnicalIssues:') && photoPageSource.includes('technicalIssues: []'),
  'source-only technical diagnostics are not surfaced as a final-output failure');
assert.ok(photoPageSource.includes('photo-family-unlocked-toolbar') && photoPageSource.includes('Добавить фото'),
  'unlocked family access replaces the marketing hero with a compact upload toolbar');
assert.ok(photoPageSource.includes('async function loadFamilyPreviewImage(item)')
  && photoPageSource.includes('const sourceImage = await loadFamilyPreviewImage(item)'),
  'per-member JPEG preparation reuses the batch preview instead of repeating source AI analysis');
assert.ok(photoPageSource.includes('async function createPreparedFamilyPhoto(index, item)')
  && photoPageSource.includes('evaluatePhotoMetadata({')
  && photoPageSource.includes("finalAnalysisMode: 'source-ai-reused'")
  && !photoPageSource.includes('async function prepareFamilyPhoto(index)'),
  'family export creates a technically valid JPEG without forcing a second AI analysis');
assert.ok(photoPageSource.includes('getFamilyArchiveLabel(familyNames[index]') && photoPageSource.includes('600x600.jpg'),
  'family ZIP filenames use the entered name or participant role instead of the source filename');
assert.ok(photoPageSource.includes('option value="Заявитель" disabled={hasOtherApplicant}'),
  'the DV family form prevents assigning more than one primary applicant');
assert.ok(photoPageSource.includes("const PHOTO_FAMILY_MANUAL_CHECKS = PHOTO_SELF_CHECKS.filter(check => ['recent', 'glasses', 'unaltered', 'quality'].includes(check.id));")
  && photoPageSource.includes('manualChecks.length}/4'),
  'family manual review uses the same four primary checks as single-photo mode');
assert.ok(photoPageSource.includes('Сетка проверки') && photoPageSource.includes('Чистый кадр'),
  'the family member preview offers the same guide and clean-frame modes as single-photo review');
assert.ok(photoPageSource.includes('function removeFamilyPhoto(index)') && photoPageSource.includes('setFamilyRoles'),
  'removing a member remaps names, roles and manual-review state to preserve participant associations');
assert.ok(photoPageSource.includes('PHOTO_ADVANCED_AI_PREFERENCE_STORAGE_KEY'));
assert.ok(photoPageSource.includes("window.localStorage.setItem(PHOTO_ADVANCED_AI_PREFERENCE_STORAGE_KEY, enableAdvancedModels ? 'enabled' : 'disabled')"),
  "a user's manual AI on/off preference is remembered on this device");
assert.ok(photoPageSource.includes("window.localStorage.getItem(PHOTO_ADVANCED_AI_PREFERENCE_STORAGE_KEY) === 'disabled'"),
  'only a saved manual opt-out overrides the enabled-by-default state');
assert.ok(photoPageSource.includes('Включён по умолчанию'),
  'the setting clearly tells users that advanced AI is enabled by default');
assert.ok(photoPageSource.includes('Текущая Web SDK MediaPipe 1.2.3'),
  'the privacy details identify the pinned local Web SDK and its on-device processing');
assert.ok(photoPageSource.includes('photo-page-settings')
  && photoPageSource.includes('Конфиденциальность обработки')
  && !photoPageSource.includes('photo-trust-stack'),
  'privacy and AI controls live once in the shared page-level settings sheet for both modes');
const familyExportHandlerStart = photoPageSource.indexOf('async function exportFamilyPhotos()');
const familyExportHandlerEnd = photoPageSource.indexOf('async function downloadDvPhoto', familyExportHandlerStart);
const familyExportHandler = familyExportHandlerStart >= 0 && familyExportHandlerEnd > familyExportHandlerStart
  ? photoPageSource.slice(familyExportHandlerStart, familyExportHandlerEnd)
  : '';
assert.ok(familyExportHandler.includes('if (item.finalBlob) continue')
  && familyExportHandler.includes('createPreparedFamilyPhoto(index, item)')
  && familyExportHandler.includes('buildStoredZip(entries)'),
  'ZIP export preserves prepared JPEGs and automatically prepares only missing files');
assert.doesNotMatch(familyExportHandler, /familyManualChecks|warningCount|ручную сверку|Сначала исправьте автоматические замечания/,
  'AI warnings and the manual checklist do not block family export');
assert.match(photoPageSource, /import \{ createPortal \} from 'react-dom'/);
assert.match(photoPageSource, /open=\{activeFamilySheetIndex === index\}/);
assert.ok(photoPageSource.includes('activeFamilySheetIndex === index && createPortal(')
  && photoPageSource.includes('document.body'),
  'each participant review is mounted into the document-level portal');
assert.match(photoPageSource, /className="apple-family-person-scroll"/);
assert.ok(familyPhotoStylesSource.includes('.apple-family-sheet-layer')
  && familyPhotoStylesSource.includes('position: fixed;')
  && familyPhotoStylesSource.includes('max-height: calc(100dvh - max(12px, env(safe-area-inset-top)))'),
  'the family review is rendered in a viewport-level overlay');
assert.ok(familyPhotoStylesSource.includes('.apple-family-person-body > .apple-family-sheet-header')
  && familyPhotoStylesSource.includes('flex: 0 0 56px')
  && familyPhotoStylesSource.includes('.apple-family-person-scroll')
  && familyPhotoStylesSource.includes('overflow-y: auto'),
  'the Done header remains outside the independently scrolling participant content');
assert.match(globalProviderSource, /viewportStableHeight/);
assert.match(globalProviderSource, /telegramApp\?\.expand\?\.\(\)/);
assert.match(globalProviderSource, /Number\.isFinite\(stableTelegramHeight\)[\s\S]{0,180}stableTelegramHeight/);
assert.match(familyPhotoStylesSource, /body:has\(\.apple-family-person-details\[open\]\) \.native-app-shell \.mobile-nav/,
  'the bottom tab bar is hidden while the participant sheet is open');
assert.match(familyPhotoStylesSource, /\.apple-family-results \.photo-family-member-overview[\s\S]{0,180}flex-direction: row !important/,
  'the participant status icon and copy remain on one horizontal line on mobile');
assert.match(familyPhotoStylesSource, /\.apple-family-results \.photo-family-manual-review[\s\S]{0,150}border: 0 !important/,
  'the manual checklist has no empty divider above or below the group');
assert.match(familyPhotoStylesSource, /\.apple-family-results \.photo-family-checklist > label \+ label[\s\S]{0,100}border-top: 1px solid/,
  'checklist separators appear only between adjacent rows');
assert.match(familyPhotoStylesSource, /\.apple-family-person-scroll[\s\S]{0,240}padding: 14px 16px calc\(28px \+ env\(safe-area-inset-bottom\)\)/,
  'the mobile participant content uses only the iPhone safe-area inset, not a tab-bar spacer');
assert.match(familyPhotoStylesSource, /\.apple-family-sheet-layer > \.apple-family-person-body[\s\S]{0,700}border-radius: 24px 24px 0 0/,
  'the mobile sheet reaches the display edge with rounded top corners only');
assert.match(familyPhotoStylesSource, /\.apple-family-sheet-backdrop[\s\S]{0,360}background: rgba\(0,0,0,\.78\)[\s\S]{0,160}backdrop-filter: blur\(8px\)/,
  'the participant sheet uses a strong blurred backdrop');
assert.match(familyPhotoStylesSource, /\.apple-family-results \.photo-family-preview-actions[\s\S]{0,260}grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\)/,
  'auto-crop and precision controls are presented as equal-width buttons');
assert.match(familyPhotoStylesSource, /\.apple-family-results \.photo-family-precision-panel > summary::after[\s\S]{0,130}content: "⌄"/,
  'the precision adjustment control has a visible disclosure arrow');
assert.ok(photoPageSource.includes("return 'Наклон вверх/вниз ' + pitch.toFixed(1) + '° — смотрите прямо в камеру и держите голову ровно.'"),
  'head-tilt warning copy does not repeat its card title');
assert.doesNotMatch(photoPageSource, /Положение головы: наклон/,
  'family warning details do not repeat the title already shown above them');
assert.ok(familyPhotoStylesSource.includes('color: #FF453A')
  && familyPhotoStylesSource.includes('photo-family-danger-action')
  && familyPhotoStylesSource.includes('background: transparent !important'),
  'member deletion uses a distinct red text action separated from the primary and secondary buttons');
assert.ok(familyPhotoStylesSource.includes('color: #FF453A'),
  'the destructive action uses an accessible red treatment in dark mode');


// Final entry-screen QA: global full-width tabs, family paywall geometry,
// shared AI settings sheet and natural agreement language.
assert.match(nativeShellSource, /photo-entry-shell/);
assert.match(nativeShellSource, /photo-mobile-nav/);
const globalMobileNavCss = sharedDesignSystemSource.slice(sharedDesignSystemSource.lastIndexOf('/* GLOBAL NATIVE MOBILE NAV'), sharedDesignSystemSource.indexOf('/* Family paywall:'));
assert.ok(globalMobileNavCss.includes('.native-app-shell .mobile-nav {') && globalMobileNavCss.includes('position: fixed !important') && globalMobileNavCss.includes('border-top: 0.5px solid'), 'the full-width iOS bar is applied to every native app route, not only Photo Checker');
assert.ok(globalMobileNavCss.includes('background: rgba(242, 242, 247, 0.92) !important'), 'the shared light navigation uses a soft system-grey glass surface rather than a white capsule');
assert.ok(globalMobileNavCss.includes('html[data-dv-theme="dark"] .native-app-shell .mobile-nav') && globalMobileNavCss.includes('background: rgba(28, 28, 30, 0.94) !important'), 'the shared navigation uses a graphite surface in dark/OLED mode');
assert.ok(globalMobileNavCss.includes('body:has(.native-app-shell .mobile-nav)::after') && globalMobileNavCss.includes('display: none !important'), 'the global dock is not covered by the floating-dock fade mask');
assert.match(photoDesignSource, /content-wrap\.has-fixed-action-bar:has\(\.photo-workspace\):not\(:has\(\.bottom-action-bar\)\)[\s\S]{0,180}padding-bottom: calc\(84px \+ env\(safe-area-inset-bottom\)\)/);
assert.doesNotMatch(photoPageSource, /<span className="photo-mode-lock"/);
assert.match(photoPageSource, /buttonLabel: 'Открыть за 399 ★'/);
assert.match(photoDesignSource, /\.photo-workspace \.photo-batch-card\.photo-family-hero[\s\S]{0,260}padding: 20px 12px 16px !important[\s\S]{0,180}border-radius: 24px/);
assert.match(photoDesignSource, /\.photo-family-hero \.quick-purchase-product,[\s\S]{0,300}padding: 16px !important[\s\S]{0,180}border-radius: 16px/);
assert.match(photoDesignSource, /\.photo-family-hero \.quick-purchase-product-copy strong[\s\S]{0,220}font-size: 17px/);
assert.match(photoDesignSource, /\.photo-family-hero \.quick-purchase-checkbox[\s\S]{0,220}width: 22px/);
assert.match(purchasePanelSource, /circularTerms && <span className="quick-purchase-checkbox"/);
assert.match(photoPageSource, /circularTerms/);
assert.match(photoDesignSource, /\.photo-family-hero \.quick-purchase-button[\s\S]{0,240}height: 48px !important[\s\S]{0,180}border-radius: 12px/);
assert.match(photoPageSource, /photo-settings-ai-dot/);
assert.match(photoPageSource, /photo-ai-consent-toggle" onClick=\{event => event\.stopPropagation\(\)\}/);
assert.match(purchasePanelSource, /Принимаю <a href="\/terms"[^>]*>условия использования<\/a> и <a href="\/privacy"[^>]*>политику конфиденциальности<\/a>/);
assert.doesNotMatch(purchasePanelSource, /ознакомился\(ась\)/);

assert.ok(photoPageSource.includes('Требуется правка кадра'));
assert.ok(photoPageSource.includes('Кадр подходит · проверьте детали'));
assert.ok(photoPageSource.includes('Сетка проверки') && photoPageSource.includes('Чистый кадр'));
assert.ok(photoPageSource.includes('cropPinchRef.current') && photoPageSource.includes('setPhotoCropZoom'));
assert.ok(photoPageSource.includes('Уровень глаз от нижнего края'));
assert.ok(photoPageSource.includes('Проверено автоматически'));
assert.ok(photoPageSource.includes('Подробный отчёт AI'));
assert.ok(photoPageSource.includes('JPEG 600 × 600 px'));
assert.ok(photoPageSource.includes('Photo Check · 149 ⭐'));
assert.ok(photoCheckSheetSource.includes('Разблокировать экспорт · 149 ⭐'));
assert.ok(photoPageSource.includes('Все требования к внешнему виду ('));
assert.ok(photoPageSource.includes('photo-result-disclosure-indicator'));
assert.ok(photoDesignSystemSource.includes('.photo-result-automated-checks[open] .photo-result-disclosure-indicator::before'));
assert.ok(photoPageSource.includes('photoPrimaryManualCompleted}/{photoPrimaryManualChecks.length}'));
assert.ok(photoPageSource.includes('photo-result-precision-panel'));
assert.ok(photoPageSource.includes('photoPurchaseInView'));
assert.ok(photoPageSource.includes('photoPrimaryManualIds = [\'recent\', \'glasses\', \'unaltered\', \'quality\']'));
assert.ok(photoDesignSystemSource.includes('grid-column:1 / -1'));
assert.ok(photoDesignSystemSource.includes('position:fixed!important'));
assert.ok(photoDesignSystemSource.includes('white-space:nowrap!important'));
assert.ok(photoDesignSystemSource.includes('min-height:36px!important'));
assert.ok(photoPageSource.includes('photo-result-sticky-action-bar'));
assert.ok(photoPageSource.includes('photo-result-settings-panel'));
assert.ok(!photoPageSource.includes('Что можно улучшить'));
assert.ok(photoDesignSystemSource.includes('photo-result-sticky-action-bar'));

assert.match(photoPageSource, /photoMode === "single" && photoVisualReport && <div className=\{["']bottom-action-bar photo-result-sticky-action-bar/);
assert.match(photoPageSource, /photoMeta && !\(photoMode === "single" && photoVisualReport\) && <div className="bottom-action-bar">/);

assert.match(photoDesignSystemSource, /\.apple-photo-result-screen \.photo-result-preview-card\s*\{[^}]*order:\s*1;/);
assert.match(photoDesignSystemSource, /\.photo-result-primary-warning\s*\{[^}]*order:\s*2;/);
assert.match(photoDesignSystemSource, /\.apple-photo-result-screen \.photo-result-purchase\s*\{[^}]*order:\s*4;/);

assert.ok(photoPageSource.includes('Все рекомендации AI'));
assert.ok(photoPageSource.includes('photo-report-grabber'));
assert.ok(photoDesignSystemSource.includes('.photo-result-full-report[open]'));
assert.ok(photoDesignSystemSource.includes('max-height:88dvh'));

assert.match(photoPageSource, /let analysisError = ''/);
assert.match(photoPageSource, /A temporary model\/network failure must not discard a valid local image or its preview/);
assert.match(photoPageSource, /analysisError[\s\S]{0,240}Фотография загружена и доступна для ручной сверки/);

assert.match(photoPageSource, /PHOTO_CANONICAL_MIME_TYPES/);
assert.match(photoPageSource, /new Blob\(\[file\], \{ type: canonicalMime \}\)/);
assert.match(photoPageSource, /createImageBitmap\(previewBlob\)/);
assert.match(photoPageSource, /imageBitmapFallback\?\.close\?\.\(\)/);

assert.match(photoPageSource, /preserveFamilyMetadata = false/,
  'family rechecks can preserve participant names and roles');
assert.match(familyPhotoStylesSource, /photo-family-overview \.photo-family-prepare-cta/,
  'the family archive action is styled within the summary card');
assert.match(familyPhotoStylesSource, /photo-settings-ai-dot/,
  'the universal settings action has an AI-off indicator');
