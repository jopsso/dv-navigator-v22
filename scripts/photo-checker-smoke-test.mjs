import assert from 'node:assert/strict';
import {
  analyzePhotoPixels,
  evaluatePhotoMetadata,
  evaluatePhotoVisual,
  getPhotoCropPlan,
  getPhotoLiveGuidance,
  PHOTO_MAX_BYTES,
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
];
for (const [name, input, expected] of cases) {
  assert.equal(evaluatePhotoMetadata(input).technicalStatus, expected, name);
}

const landmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
landmarks[10] = { x: 0.5, y: 0.2, z: 0 };
landmarks[152] = { x: 0.5, y: 0.8, z: 0 };
landmarks[33] = { x: 0.4, y: 0.42, z: 0 };
landmarks[263] = { x: 0.6, y: 0.42, z: 0 };
landmarks[234] = { x: 0.34, y: 0.5, z: 0 };
landmarks[454] = { x: 0.66, y: 0.5, z: 0 };
landmarks[1] = { x: 0.5, y: 0.55, z: 0 };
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
};

const clean = evaluatePhotoVisual({
  faceDetectionAvailable: true,
  faceCount: 1,
  landmarks,
  blendshapes,
  pixelMetrics: pixels,
});
assert.equal(clean.visualStatus, 'pass');
assert.equal(clean.warningCount, 0);
for (const id of ['head-size', 'eye-line', 'centering', 'frontal', 'eyes', 'expression']) {
  assert.equal(clean.checks.find(item => item.id === id).status, 'pass');
}
const unavailable = evaluatePhotoVisual({ faceDetectionAvailable: false, pixelMetrics: pixels });
assert.equal(unavailable.checks.find(item => item.id === 'face-detection').status, 'unknown');
assert.equal(unavailable.visualStatus, 'review');
const multiple = evaluatePhotoVisual({ faceDetectionAvailable: true, faceCount: 2, pixelMetrics: pixels });
assert.equal(multiple.checks.find(item => item.id === 'face-detection').status, 'warning');

const crop = getPhotoCropPlan(landmarks, 1200, 1200);
assert.ok(crop && crop.size <= 1200);
assert.ok(crop.x >= 0 && crop.y >= 0);
assert.equal(getPhotoCropPlan(landmarks, 400, 300), null);
assert.equal(getPhotoCropPlan(null, 1000, 1000), null);
assert.throws(() => analyzePhotoPixels(null), /браузер/);



const liveReady = getPhotoLiveGuidance({faceCount:1,landmarks,frameAspectRatio:1,brightness:150});
assert.equal(liveReady.status,'ready');
assert.equal(getPhotoLiveGuidance({faceCount:0}).status,'warning');
assert.equal(getPhotoLiveGuidance({faceCount:2}).status,'warning');
assert.match(getPhotoLiveGuidance({faceCount:1,landmarks,brightness:40}).message,/освещения/i);
const tooSmall=landmarks.map(point=>({...point}));
tooSmall[10]={x:.5,y:.3,z:0}; tooSmall[152]={x:.5,y:.7,z:0};
assert.match(getPhotoLiveGuidance({faceCount:1,landmarks:tooSmall}).message,/ближе/i);
const portraitScale = getPhotoLiveGuidance({faceCount:1,landmarks,frameAspectRatio:0.75});
assert.match(portraitScale.message,/ближе/i);

console.log('All ' + (cases.length + 20) + ' Photo Checker tests passed.');
