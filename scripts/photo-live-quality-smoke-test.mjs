import assert from 'node:assert/strict';
import { getPhotoLiveQualityGuidance, getPhotoLiveEyeLinePosition, getPhotoLiveFaceOutline, measurePhotoLiveFrame } from '../lib/photo-live-quality.mjs';

const good = getPhotoLiveQualityGuidance({
  faceWidthRatio: 0.32,
  sharpnessScore: 22,
  clippedDarkRatio: 0.02,
  clippedLightRatio: 0.02,
  faceLightDifference: 24,
  faceBrightness: 160,
});
assert.equal(good, null, 'balanced framing and quality do not add a false warning');

assert.equal(
  getPhotoLiveQualityGuidance({ faceWidthRatio: 0.15 }).reason,
  'face-too-small',
  'small face produces a move-closer hint'
);
assert.equal(
  getPhotoLiveQualityGuidance({ faceWidthRatio: 0.55 }).reason,
  'face-too-large',
  'large face produces a move-back hint'
);
assert.equal(
  getPhotoLiveQualityGuidance({ sharpnessScore: 1.5 }).reason,
  'possible-blur',
  'very weak face detail produces a conservative focus warning'
);
assert.equal(
  getPhotoLiveQualityGuidance({ clippedLightRatio: 0.2 }).reason,
  'clipped-exposure',
  'strong highlight clipping is surfaced'
);
assert.equal(
  getPhotoLiveQualityGuidance({ faceLightDifference: 62 }).reason,
  'uneven-face-light',
  'strong left/right lighting imbalance is surfaced'
);
assert.equal(
  getPhotoLiveQualityGuidance({ faceBrightness: 24 }).reason,
  'face-exposure',
  'severely underexposed face is surfaced'
);
assert.equal(
  getPhotoLiveQualityGuidance({ faceBrightness: 252 }).reason,
  'face-exposure',
  'severely overexposed face is surfaced'
);
assert.equal(
  getPhotoLiveQualityGuidance({ sharpnessScore: null, faceWidthRatio: null }),
  null,
  'unavailable metrics do not block capture'
);

const width = 64;
const height = 64;
const flat = new Uint8ClampedArray(width * height * 4);
for (let i = 0; i < width * height; i += 1) {
  flat[i * 4] = 160;
  flat[i * 4 + 1] = 160;
  flat[i * 4 + 2] = 160;
  flat[i * 4 + 3] = 255;
}
const landmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
landmarks[10] = { x: 0.5, y: 0.25, z: 0 };
landmarks[152] = { x: 0.5, y: 0.78, z: 0 };
landmarks[33] = { x: 0.4, y: 0.42, z: 0 };
landmarks[263] = { x: 0.6, y: 0.42, z: 0 };
landmarks[234] = { x: 0.34, y: 0.5, z: 0 };
landmarks[454] = { x: 0.66, y: 0.5, z: 0 };
const measured = measurePhotoLiveFrame({ pixelData: flat, width, height, landmarks });
assert.ok(Math.abs(measured.brightness - 160) < 1e-8, 'frame brightness uses stable floating-point precision');
assert.equal(measured.sharpnessScore, 0, 'a featureless face region is recognized as having no edge detail');
assert.ok(Math.abs(measured.faceWidthRatio - 0.32) < 1e-9);
const landscapeMeasure = measurePhotoLiveFrame({
  pixelData: flat, width, height, landmarks, frameAspectRatio: 1.5,
});
const portraitMeasure = measurePhotoLiveFrame({
  pixelData: flat, width, height, landmarks, frameAspectRatio: 0.75,
});
assert.ok(Math.abs(landscapeMeasure.faceWidthRatio - 0.48) < 1e-9,
  'landscape crop expresses face width against the visible square viewport');
assert.ok(Math.abs(portraitMeasure.faceWidthRatio - 0.32) < 1e-9,
  'portrait source retains full frame width in the square viewport');
assert.equal(measured.clippedDarkRatio, 0);
assert.equal(measured.clippedLightRatio, 0);
assert.ok(Math.abs(measured.faceBrightness - 160) < 1e-8);
assert.equal(measured.faceClippedDarkRatio, 0);
assert.equal(measured.faceClippedLightRatio, 0);
assert.equal(measured.faceLightDifference, 0);
assert.ok(measured.backgroundSpread === 0);


// A bright white background is appropriate for a DV photo and must not be
// mistaken for a blown-out face. Exposure is evaluated in the detected face ROI.
const whiteBackdrop = new Uint8ClampedArray(width * height * 4);
for (let i = 0; i < width * height; i += 1) {
  whiteBackdrop[i * 4] = 255;
  whiteBackdrop[i * 4 + 1] = 255;
  whiteBackdrop[i * 4 + 2] = 255;
  whiteBackdrop[i * 4 + 3] = 255;
}
for (let y = 16; y < 50; y += 1) {
  for (let x = 21; x < 43; x += 1) {
    const offset = (y * width + x) * 4;
    whiteBackdrop[offset] = 160;
    whiteBackdrop[offset + 1] = 160;
    whiteBackdrop[offset + 2] = 160;
  }
}
const whiteBackgroundMetrics = measurePhotoLiveFrame({
  pixelData: whiteBackdrop, width, height, landmarks,
});
assert.ok(whiteBackgroundMetrics.clippedLightRatio > 0.18,
  'the entire frame contains a large white background');
assert.equal(whiteBackgroundMetrics.faceClippedLightRatio, 0,
  'the face ROI remains free from white-background clipping');
assert.equal(getPhotoLiveQualityGuidance({
  faceBrightness: whiteBackgroundMetrics.faceBrightness,
  clippedDarkRatio: whiteBackgroundMetrics.faceClippedDarkRatio,
  clippedLightRatio: whiteBackgroundMetrics.faceClippedLightRatio,
}), null, 'white background does not produce a false face-exposure warning');

assert.equal(measurePhotoLiveFrame({ pixelData: null, width, height }), null);
assert.equal(measurePhotoLiveFrame({ pixelData: flat, width: 2, height: 2 }), null);



assert.equal(getPhotoLiveEyeLinePosition(landmarks, 1), 42,
  'square preview tracks the detected eye line');
assert.equal(getPhotoLiveEyeLinePosition(landmarks, 1.5), 42,
  'landscape crop does not change vertical eye position');
assert.equal(getPhotoLiveEyeLinePosition(landmarks, 0.75), 39.3,
  'portrait crop maps vertical eye position into visible preview');
assert.equal(getPhotoLiveEyeLinePosition(null, 1), null,
  'missing eye landmarks do not render a misleading guide');

const outlineLandmarks = Array.from({ length: 478 }, () => ({ x: 0.25, y: 0.4, z: 0 }));
const squareOutline = getPhotoLiveFaceOutline(outlineLandmarks, 1);
assert.ok(squareOutline.includes('750,400'), 'front camera contour is mirrored in square preview');
const landscapeOutline = getPhotoLiveFaceOutline(outlineLandmarks, 1.5);
assert.ok(landscapeOutline.includes('875,400'), 'landscape object-fit crop is mapped correctly');
const portraitOutline = getPhotoLiveFaceOutline(outlineLandmarks, 0.75);
assert.ok(portraitOutline.includes('750,367'), 'portrait object-fit crop is mapped correctly');
assert.equal(getPhotoLiveFaceOutline(null, 1), '', 'missing landmarks do not render an outline');

console.log('All Live Camera quality tests passed.');
