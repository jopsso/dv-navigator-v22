import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluatePhotoSegmentationMasks, evaluatePhotoVisual, getPhotoCropPlan, PHOTO_DV_REQUIREMENTS } from '../lib/photo-checker.mjs';
import { measureLaplacianSharpness, measurePhotoRegionSharpness } from '../lib/photo-quality-diagnostics.mjs';
import { inferPhotoSegmentationMaskCategories, isPhotoAccessoryDeviceConstrained, isPhotoSegmentationDeviceConstrained, resolvePhotoSegmentationCategoryIndex, PHOTO_MODEL_MANIFEST } from '../lib/photo-vision.mjs';
import { DV_SMART_PHOTO_ENGINE_VERSION } from '../lib/dv-smart-photo-validator.mjs';
import {
  buildPhotoModelEvaluationReport,
  validatePhotoModelEvaluationDataset,
} from './photo-model-evaluation.mjs';

assert.equal(DV_SMART_PHOTO_ENGINE_VERSION, '2.3.0-stage-e');
assert.equal(PHOTO_DV_REQUIREMENTS.version, 'DV-ENTRY-PHOTO-2026-12-02');
assert.equal(PHOTO_MODEL_MANIFEST.tasksVision.version, '1.2.3');
assert.match(PHOTO_MODEL_MANIFEST.faceLandmarker.sha256, /^[a-f0-9]{64}$/);
assert.match(PHOTO_MODEL_MANIFEST.hairSegmenter.sha256, /^[a-f0-9]{64}$/);
assert.match(PHOTO_MODEL_MANIFEST.selfieSegmenter.sha256, /^[a-f0-9]{64}$/);

const visionSource = readFileSync(new URL('../lib/photo-vision.mjs', import.meta.url), 'utf8');
assert.ok(visionSource.includes('@mediapipe/tasks-vision@1.2.3'), 'MediaPipe runtime must use an exact version.');
assert.ok(!visionSource.includes('/latest/'), 'Model URLs must not use mutable latest aliases.');
assert.ok(visionSource.includes('crypto.subtle.digest'), 'Downloaded models must be integrity-checked before loading.');
assert.ok(visionSource.includes("cache: 'force-cache'"), 'Browser cache must be preferred for repeat/intermittent-offline use.');
assert.ok(visionSource.includes('modelAssetBuffer'), 'Verified model buffers must be passed to the MediaPipe runtime.');
assert.ok(visionSource.includes('isPhotoSegmentationDeviceConstrained'), 'segmentation must use an explicit CPU/memory budget.');
assert.equal(isPhotoSegmentationDeviceConstrained({ hardwareConcurrency: 4, deviceMemory: 0 }), false,
  'modern iPhone Safari with four reported cores and no deviceMemory API should run segmentation');
assert.equal(isPhotoSegmentationDeviceConstrained({ hardwareConcurrency: 2, deviceMemory: 8 }), false,
  'Pixel-class Android with a sufficient reported memory budget should run segmentation');
assert.equal(isPhotoSegmentationDeviceConstrained({ hardwareConcurrency: 8, deviceMemory: 2 }), true,
  'devices with at most 2 GB of reported memory must keep manual segmentation review');
assert.equal(isPhotoSegmentationDeviceConstrained({ hardwareConcurrency: 3, deviceMemory: 0 }), true,
  'low-core devices without a memory estimate must fail closed');
const binaryMask255 = new Uint8Array(20 * 20).fill(255);
for (let y = 7; y <= 12; y += 1) {
  for (let x = 7; x <= 12; x += 1) binaryMask255[y * 20 + x] = 0;
}
const landmarkFixture = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
landmarkFixture[1] = { x: 0.5, y: 0.5, z: 0 };
assert.deepEqual(
  inferPhotoSegmentationMaskCategories({ data: binaryMask255, width: 20, height: 20, landmarks: landmarkFixture }),
  { foregroundCategory: 0, backgroundCategory: 255, source: 'face-landmark-and-corner-samples' },
  'SelfieSegmenter 0/255 maps must infer person at the nose and background at the corners'
);
const binaryMask01 = new Uint8Array(20 * 20).fill(1);
for (let y = 7; y <= 12; y += 1) {
  for (let x = 7; x <= 12; x += 1) binaryMask01[y * 20 + x] = 0;
}
assert.deepEqual(
  inferPhotoSegmentationMaskCategories({ data: binaryMask01, width: 20, height: 20, landmarks: landmarkFixture }),
  { foregroundCategory: 0, backgroundCategory: 1, source: 'face-landmark-and-corner-samples' },
  'the same semantic resolver must support compact 0/1 category maps'
);
assert.equal(resolvePhotoSegmentationCategoryIndex(['selfie'], 'person', 1), 1,
  'the SelfieSegmenter metadata label must map to the documented foreground category 1');
assert.equal(resolvePhotoSegmentationCategoryIndex(['selfie'], 'background', 0), 0,
  'the SelfieSegmenter background remains the documented category 0 even when metadata lists only selfie');
assert.equal(resolvePhotoSegmentationCategoryIndex(['background', 'hair'], 'hair', 1), 1);
assert.equal(resolvePhotoSegmentationCategoryIndex(['background', 'hair'], 'background', 0), 0);
assert.equal(isPhotoSegmentationDeviceConstrained({}), true,
  'unknown resource budgets must retain manual review');
assert.equal(isPhotoAccessoryDeviceConstrained({ hardwareConcurrency: 4, deviceMemory: 0 }), false,
  'modern iPhone Safari profiles with four reported cores and unknown deviceMemory should be eligible');
assert.equal(isPhotoAccessoryDeviceConstrained({ hardwareConcurrency: 2, deviceMemory: 8 }), false,
  'Pixel-class devices with sufficient reported memory should be eligible even when Chromium reports two cores');
assert.equal(isPhotoAccessoryDeviceConstrained({ hardwareConcurrency: 8, deviceMemory: 2 }), true,
  'two-gigabyte devices must skip the optional 41 MB model');
assert.equal(isPhotoAccessoryDeviceConstrained({ hardwareConcurrency: 2, deviceMemory: 0 }), true,
  'two-core devices without a memory budget must skip the optional model');
assert.equal(isPhotoAccessoryDeviceConstrained({ hardwareConcurrency: 3, deviceMemory: 0 }), true,
  'three-core devices without a memory budget must skip the optional model');
assert.equal(isPhotoAccessoryDeviceConstrained({}), true,
  'unknown resource budgets must fail closed for optional model loading');
// Regional blur diagnostics are scale-dependent and intentionally remain
// advisory until calibrated on independently labelled real DV portraits.
const sharpLuma = new Float32Array(96 * 96);
const flatLuma = new Float32Array(96 * 96).fill(128);
for (let y = 0; y < 96; y += 1) {
  for (let x = 0; x < 96; x += 1) {
    sharpLuma[y * 96 + x] = (x + y) % 2 ? 238 : 18;
  }
}
const region = { left: 5, top: 5, right: 91, bottom: 91 };
assert.equal(measureLaplacianSharpness(flatLuma, 96, 96, region).value, 0);
assert.ok(measureLaplacianSharpness(sharpLuma, 96, 96, region).value > 0);

const diagnosticLandmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
diagnosticLandmarks[10] = { x: 0.5, y: 0.2, z: 0 };
diagnosticLandmarks[152] = { x: 0.5, y: 0.8, z: 0 };
diagnosticLandmarks[234] = { x: 0.3, y: 0.5, z: 0 };
diagnosticLandmarks[454] = { x: 0.7, y: 0.5, z: 0 };
diagnosticLandmarks[33] = { x: 0.4, y: 0.4, z: 0 };
diagnosticLandmarks[133] = { x: 0.47, y: 0.4, z: 0 };
diagnosticLandmarks[159] = { x: 0.435, y: 0.38, z: 0 };
diagnosticLandmarks[145] = { x: 0.435, y: 0.42, z: 0 };
diagnosticLandmarks[263] = { x: 0.53, y: 0.4, z: 0 };
diagnosticLandmarks[362] = { x: 0.6, y: 0.4, z: 0 };
diagnosticLandmarks[386] = { x: 0.565, y: 0.38, z: 0 };
diagnosticLandmarks[374] = { x: 0.565, y: 0.42, z: 0 };
const regionalSharpness = measurePhotoRegionSharpness({
  luma: sharpLuma,
  width: 96,
  height: 96,
  landmarks: diagnosticLandmarks,
});
assert.equal(regionalSharpness.available, true);
assert.equal(regionalSharpness.leftEye.available, true);
assert.equal(regionalSharpness.rightEye.available, true);
assert.equal(regionalSharpness.calibrated, false);
assert.equal(measurePhotoRegionSharpness({ luma: sharpLuma, width: 96, height: 96 }).available, false);

const backgroundPixels = new Uint8ClampedArray(20 * 20 * 4);
for (let y = 0; y < 20; y += 1) {
  for (let x = 0; x < 20; x += 1) {
    const offset = (y * 20 + x) * 4;
    const value = 90 + x * 7;
    backgroundPixels[offset] = value;
    backgroundPixels[offset + 1] = value;
    backgroundPixels[offset + 2] = value;
    backgroundPixels[offset + 3] = 255;
  }
}
const backgroundMask = new Uint8Array(20 * 20);
const segmentedBackground = evaluatePhotoSegmentationMasks({
  hairMask: { width: 20, height: 20, data: backgroundMask },
  personMask: { width: 20, height: 20, data: backgroundMask },
  pixelData: backgroundPixels,
  pixelWidth: 20,
  pixelHeight: 20,
});
assert.equal(segmentedBackground.available, true);
assert.ok(segmentedBackground.backgroundMetrics.regionalBrightnessSpread > 80,
  'the spatial background diagnostic must detect a broad left-to-right luminance gradient');

const whitePixels = new Uint8ClampedArray(40 * 40 * 4);
const whiteCategoryMask = new Uint8Array(40 * 40);
const whiteConfidence = new Float32Array(40 * 40).fill(0.99);
for (let index = 0; index < 40 * 40; index += 1) {
  const offset = index * 4;
  whitePixels[offset] = 248;
  whitePixels[offset + 1] = 247;
  whitePixels[offset + 2] = 244;
  whitePixels[offset + 3] = 255;
}
// A few uncertain dark edge pixels are foreground hair/shoulder leakage, not background.
for (let y = 0; y < 40; y += 1) {
  for (let x = 0; x < 8; x += 1) {
    const index = y * 40 + x;
    whitePixels[index * 4] = 20;
    whitePixels[index * 4 + 1] = 20;
    whitePixels[index * 4 + 2] = 20;
    whiteConfidence[index] = 0.2;
  }
}
// SelfieSegmenter returns a one-channel person probability. Its category mask
// can be byte-encoded as 0/255; those bytes must not be compared directly to
// class indexes 0/1. Confidence must select the true background pixels.
const selfieCategoryMask = new Uint8Array(40 * 40).fill(255);
const selfieForegroundConfidence = new Float32Array(40 * 40).fill(0.01);
const selfieBackgroundConfidence = new Float32Array(40 * 40).fill(0.99);
for (let y = 0; y < 40; y += 1) {
  for (let x = 0; x < 8; x += 1) {
    const index = y * 40 + x;
    selfieCategoryMask[index] = 0;
    selfieForegroundConfidence[index] = 0.96;
    selfieBackgroundConfidence[index] = 0.04;
  }
}
const whiteBackgroundResult = evaluatePhotoSegmentationMasks({
  hairMask: { width: 40, height: 40, data: whiteCategoryMask },
  personMask: {
    width: 40, height: 40, data: selfieCategoryMask,
    foregroundCategory: 1, backgroundCategory: 0,
    foregroundConfidenceData: selfieForegroundConfidence,
    backgroundConfidenceData: selfieBackgroundConfidence,
  },
  pixelData: whitePixels,
  pixelWidth: 40,
  pixelHeight: 40,
});
assert.ok(whiteBackgroundResult.backgroundMetrics.brightness > 240,
  'SelfieSegmenter confidence must select the white background, not dark person pixels, even when its category mask is byte-encoded 0/255');
assert.ok(whiteBackgroundResult.backgroundMetrics.coverage > 0.75);
assert.equal(whiteBackgroundResult.backgroundMetrics.confidenceFiltered, true);

const syntheticLandmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
syntheticLandmarks[10] = { x: 0.5, y: 0.25, z: 0 };
syntheticLandmarks[152] = { x: 0.5, y: 0.78, z: 0 };
syntheticLandmarks[234] = { x: 0.34, y: 0.5, z: 0 };
syntheticLandmarks[454] = { x: 0.66, y: 0.5, z: 0 };
const syntheticHair = new Uint8Array(100 * 100);
const syntheticPerson = new Uint8Array(100 * 100);
for (let y = 20; y < 30; y += 1) {
  for (let x = 32; x < 68; x += 1) {
    syntheticHair[y * 100 + x] = 1;
    syntheticPerson[y * 100 + x] = 1;
  }
}
const detectedHairTop = evaluatePhotoSegmentationMasks({
  hairMask: { width: 100, height: 100, data: syntheticHair },
  personMask: { width: 100, height: 100, data: syntheticPerson },
  landmarks: syntheticLandmarks,
});
assert.equal(detectedHairTop.headTopDetected, true, 'a stable hair region above the forehead must yield a head-top estimate');
assert.equal(detectedHairTop.headTopSource, 'hair-mask');
assert.ok(detectedHairTop.headHeightPct > 50 && detectedHairTop.headHeightPct < 60);

const missedHair = new Uint8Array(100 * 100);
const personSilhouette = new Uint8Array(100 * 100);
for (let y = 20; y < 30; y += 1) {
  for (let x = 32; x < 68; x += 1) personSilhouette[y * 100 + x] = 1;
}
const silhouetteTop = evaluatePhotoSegmentationMasks({
  hairMask: { width: 100, height: 100, data: missedHair },
  personMask: { width: 100, height: 100, data: personSilhouette },
  landmarks: syntheticLandmarks,
});
assert.equal(silhouetteTop.hairDetected, false);
assert.equal(silhouetteTop.headTopDetected, true, 'the person silhouette must back up hair-mask misses');
assert.equal(silhouetteTop.headTopSource, 'person-silhouette');

const fallbackPixels = {
  brightness: 165,
  contrast: 48,
  sharpness: 50,
  backgroundBrightness: 242,
  backgroundSpread: 18,
  backgroundSaturation: 12,
  clippedDarkRatio: 0.01,
  clippedLightRatio: 0.01,
  edgeBackgroundBrightness: 150,
  edgeBackgroundSpread: 72,
  edgeBackgroundDarkRatio: 0.35,
  backgroundCornerMetrics: { cleanCount: 3, clearlyBadCount: 1, meanBrightness: 242, spread: 18 },
};
const cornerBackground = evaluatePhotoVisual({ faceDetectionAvailable: false, pixelMetrics: fallbackPixels });
assert.equal(cornerBackground.checks.find(item => item.id === 'background')?.status, 'pass',
  'bright clean corners must not be rejected because dark hair/clothing touches the image border');
const basePixels = {
  brightness: 165,
  contrast: 48,
  sharpness: 50,
  backgroundBrightness: 232,
  backgroundSpread: 8,
  backgroundSaturation: 12,
  edgeBackgroundBrightness: 232,
  edgeBackgroundSpread: 8,
  edgeBackgroundDarkRatio: 0,
  clippedDarkRatio: 0.01,
  clippedLightRatio: 0.01,
  faceClippedDarkRatio: 0,
  faceClippedLightRatio: 0,
  faceLightDifference: 8,
  eyeGlare: { available: false },
};
const lighterFace = evaluatePhotoVisual({
  faceDetectionAvailable: false,
  pixelMetrics: { ...basePixels, faceBrightness: 220 },
});
const darkerFace = evaluatePhotoVisual({
  faceDetectionAvailable: false,
  pixelMetrics: { ...basePixels, faceBrightness: 24 },
});
const statuses = report => Object.fromEntries(report.checks.map(item => [item.id, item.status]));
assert.deepEqual(statuses(lighterFace), statuses(darkerFace), 'absolute skin/face luminance must not change warning decisions');
assert.equal(
  darkerFace.checks.find(item => item.id === 'exposure')?.status,
  'pass',
  'exposure must use clipping, not an absolute face brightness threshold'
);

const landmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
landmarks[10] = { x: 0.5, y: 0.2, z: 0 };
landmarks[152] = { x: 0.5, y: 0.705, z: 0 };
landmarks[33] = { x: 0.4, y: 0.42, z: 0 };
landmarks[263] = { x: 0.6, y: 0.42, z: 0 };
landmarks[234] = { x: 0.34, y: 0.5, z: 0 };
landmarks[454] = { x: 0.66, y: 0.5, z: 0 };
landmarks[1] = { x: 0.5, y: 0.55, z: 0 };

const evaluateSegmentedBackgroundStatus = (backgroundMetrics) => evaluatePhotoVisual({
  faceDetectionAvailable: true,
  faceCount: 1,
  landmarks,
  blendshapes: [],
  pixelMetrics: basePixels,
  segmentation: {
    available: true,
    hairDetected: true,
    headTopDetected: true,
    headTopSource: 'hair-mask',
    headHeightPct: 60,
    backgroundMetrics: {
      sampleCount: 1200,
      coverage: 0.5,
      regionalBrightnessSpread: 18,
      darkRatio: 0.001,
      confidenceFiltered: true,
      ...backgroundMetrics,
    },
  },
  facePose: { available: true, yawDegrees: 0, pitchDegrees: 0, rollDegrees: 0 },
}).checks.find(item => item.id === 'background')?.status;

assert.equal(evaluateSegmentedBackgroundStatus({
  brightness: 249, spread: 17, saturation: 3, darkRatio: 0.001,
}), 'pass', 'a clean white background must pass');
assert.equal(evaluateSegmentedBackgroundStatus({
  brightness: 199, spread: 16, saturation: 3, darkRatio: 0.001,
}), 'pass', 'a clean off-white background must pass');
assert.equal(evaluateSegmentedBackgroundStatus({
  brightness: 240, spread: 32, saturation: 12.5, darkRatio: 0,
}), 'warning', 'a bright but textured brick background must not pass');
assert.equal(evaluateSegmentedBackgroundStatus({
  brightness: 194, spread: 18, saturation: 64, darkRatio: 0,
}), 'warning', 'a blue background must not pass');
const coveredHead = evaluatePhotoVisual({
  faceDetectionAvailable: true,
  faceCount: 1,
  landmarks,
  blendshapes: [],
  pixelMetrics: basePixels,
  segmentation: {
    available: true,
    hairDetected: false,
    headHeightPct: null,
    backgroundMetrics: {
      sampleCount: 200,
      brightness: 232,
      spread: 8,
      saturation: 12,
      darkRatio: 0.01,
      coverage: 0.4,
    },
  },
  facePose: { available: true, yawDegrees: 0, pitchDegrees: 0, rollDegrees: 0 },
});
assert.equal(
  coveredHead.checks.find(item => item.id === 'head-size')?.status,
  'unknown',
  'a covered or unsegmented hairline must lead to manual measurement, not a rejection warning'
);
const personTopVisual = evaluatePhotoVisual({
  faceDetectionAvailable: true,
  faceCount: 1,
  landmarks,
  blendshapes: [],
  pixelMetrics: basePixels,
  segmentation: {
    available: true,
    hairDetected: false,
    headTopDetected: true,
    headTopSource: 'person-silhouette',
    headHeightPct: 61,
    backgroundMetrics: { sampleCount: 200, brightness: 245, spread: 8, saturation: 2, darkRatio: 0, coverage: 0.4 },
  },
  facePose: { available: true, yawDegrees: 0, pitchDegrees: 0, rollDegrees: 0 },
});
assert.equal(personTopVisual.measurements.headHeightPct, 61);
assert.equal(personTopVisual.checks.find(item => item.id === 'head-size')?.status, 'unknown',
  'person silhouette crown estimates must remain manual-review signals');
assert.equal(
  getPhotoCropPlan(landmarks, 600, 600, {
    available: true, hairDetected: false, headTopDetected: true,
    headTopSource: 'person-silhouette', headHeightPct: 60,
  })?.hairlineEstimateApplied,
  true,
  'person-silhouette crown estimates may guide crop but must remain visually marked as approximate'
);

const syntheticDataset = {
  schemaVersion: 1,
  datasetVersion: 'synthetic-smoke-only',
  consent: { allParticipantsConsented: true, guardianConsentForMinors: true },
  modelVersions: {
    tasksVision: '1.2.3',
    faceLandmarker: '1',
    hairSegmenter: '1',
    selfieSegmenter: '1',
  },
  cases: [
    {
      id: 'synthetic-001',
      consent: true,
      cohorts: {
        lighting: 'low',
        camera: 'older-phone',
        skinToneSelfReported: 'deep',
        hairStyle: 'coily',
        headCovering: 'religious-allowed',
        ageBand: 'adult',
        faceOcclusion: 'none',
        jpegQuality: 'strong',
      },
      labels: { background: true, eyewear: false, headwear: true },
      predictions: { background: true, eyewear: true, headwear: null },
    },
    {
      id: 'synthetic-002',
      consent: true,
      cohorts: {
        lighting: 'backlit',
        camera: 'modern-phone',
        skinToneSelfReported: 'light',
        hairStyle: 'straight',
        headCovering: 'none',
        ageBand: 'infant',
        faceOcclusion: 'none',
        jpegQuality: 'medium',
      },
      labels: { background: true, eyewear: true, headwear: null },
      predictions: { background: false, eyewear: true, headwear: null },
    },
    {
      id: 'synthetic-003',
      consent: true,
      cohorts: {
        lighting: 'even',
        camera: 'webcam',
        skinToneSelfReported: 'medium',
        hairStyle: 'curly',
        headCovering: 'none',
        ageBand: 'child',
        faceOcclusion: 'glasses-glare',
        jpegQuality: 'low',
      },
      labels: { background: false, eyewear: true, headwear: null },
      predictions: { background: true, eyewear: false, headwear: null },
    },
    {
      id: 'synthetic-004',
      consent: true,
      cohorts: {
        lighting: 'uneven',
        camera: 'older-phone',
        skinToneSelfReported: 'not-reported',
        hairStyle: 'covered',
        headCovering: 'religious-allowed',
        ageBand: 'adult',
        faceOcclusion: 'partial',
        jpegQuality: 'strong',
      },
      labels: { background: false, eyewear: false, headwear: null },
      predictions: { background: false, eyewear: false, headwear: null },
    },
  ],
};

assert.equal(validatePhotoModelEvaluationDataset(syntheticDataset), true);
const report = buildPhotoModelEvaluationReport(syntheticDataset, {
  minCohortSize: 2,
  minPositiveCases: 1,
  minNegativeCases: 1,
});
assert.equal(report.totalCases, 4);
assert.equal(report.algorithms.background.overall.tp, 1);
assert.equal(report.algorithms.background.overall.fp, 1);
assert.equal(report.algorithms.background.overall.fn, 1);
assert.equal(report.algorithms.background.overall.tn, 1);
assert.equal(report.algorithms.background.overall.falsePositiveRate, 0.5);
assert.equal(report.algorithms.background.overall.falseNegativeRate, 0.5);
assert.equal(report.algorithms.background.overall.precision, 0.5);
assert.equal(report.algorithms.background.overall.recall, 0.5);
assert.equal(report.algorithms.background.overall.sensitivity, 0.5);
assert.equal(report.algorithms.background.overall.specificity, 0.5);
assert.equal(report.algorithms.background.overall.balancedAccuracy, 0.5);
assert.equal(report.algorithms.background.overall.adequateSample, true);
assert.equal(report.algorithms.background.readiness.overallAdequate, true);
assert.equal(report.algorithms.background.readiness.allCohortsAdequate, false);
assert.equal(report.calibrationReadiness.ready, false,
  'four synthetic fixtures can validate metrics but cannot calibrate production thresholds');
assert.equal(report.calibrationReadiness.status, 'insufficient-representative-sample');
assert.ok(report.algorithms.background.cohorts.skinToneSelfReported.deep);
assert.ok(report.algorithms.background.overall.fpr95Wilson);
assert.ok(report.algorithms.background.overall.fnr95Wilson);
assert.equal(report.algorithms.headwear.overall.notAssessableGold, 3);
assert.equal(report.algorithms.headwear.overall.unavailablePredictions, 1);
assert.equal(report.algorithms.headwear.overall.modelCoverage, 0);
assert.equal(report.algorithms.headwear.overall.falseNegativeRate, null);

const withoutConsent = structuredClone(syntheticDataset);
withoutConsent.cases[0].consent = false;
assert.throws(() => validatePhotoModelEvaluationDataset(withoutConsent), /individual consent/i);
const withRawPhoto = structuredClone(syntheticDataset);
withRawPhoto.cases[0].photoUrl = 'https://example.invalid/photo.jpg';
assert.throws(() => validatePhotoModelEvaluationDataset(withRawPhoto), /Raw photos/i);

const validatorSource = readFileSync(new URL('../lib/dv-smart-photo-validator.mjs', import.meta.url), 'utf8');
assert.ok(validatorSource.includes('enableAdvancedModels = true'));
assert.ok(validatorSource.includes('advanced-ai-disabled-by-user'));
assert.ok(validatorSource.includes("? 'pixel-only'"));

const photoPage = readFileSync(new URL('../app/photo/page.js', import.meta.url), 'utf8');
assert.ok(photoPage.includes('Распознавание лица, измерения и кадрирование выполняются на устройстве'));
assert.ok(photoPage.includes('Файл изображения не отправляется на серверы DV Navigator, Vercel или Supabase'));
assert.ok(photoPage.includes('role="progressbar"'));
assert.ok(photoPage.includes('photoAnalysisProgress'));
assert.ok(photoPage.includes('photoAdvancedAiEnabled'));
assert.ok(photoPage.includes('role="switch" aria-label="Расширенный AI-анализ"'));
assert.ok(photoPage.includes('checked={photoAdvancedAiEnabled}'));
assert.ok(photoPage.includes('Включён по умолчанию'));
assert.ok(photoPage.includes('Текущая Web SDK MediaPipe 1.2.3'));
assert.doesNotMatch(photoPage, /согласие на отправку технических метрик/);

const privacyPage = readFileSync(new URL('../app/privacy/page.js', import.meta.url), 'utf8');
assert.ok(privacyPage.includes('текущая Web SDK не включает телеметрию'));
assert.ok(privacyPage.includes('Расширенный AI-анализ включён по умолчанию'));
assert.ok(privacyPage.includes('общее <a href="https://developers.google.com/edge/mediapipe/solutions/privacy"'));
assert.ok(privacyPage.includes('перед каждым обновлением Web SDK'));
assert.ok(privacyPage.includes('Сам файл фотографии и пиксели изображения не отправляются'));

console.log('Stage C privacy/model-integrity and Stage D regional quality diagnostics smoke tests passed.');
