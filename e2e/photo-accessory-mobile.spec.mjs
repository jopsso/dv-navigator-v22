import { test, expect } from '@playwright/test';
import { isPhotoAccessoryDeviceConstrained, isPhotoSegmentationDeviceConstrained } from '../lib/photo-vision.mjs';

test.skip(
  process.env.NEXT_PUBLIC_DV_PHOTO_ACCESSORY_MODEL_ENABLED !== 'true',
  'The optional 41 MB FaceAttribNet model is disabled in normal builds.'
);

test('FaceAttribNet runs locally in the mobile browser profile', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.goto('/photo', { waitUntil: 'domcontentloaded' });

  const result = await page.evaluate(() => new Promise((resolve, reject) => {
    const startedAt = performance.now();
    const requestId = 73;
    const worker = new Worker('/photo-accessory-inference-worker.js', {
      type: 'module',
      name: 'face-attribnet-mobile-smoke',
    });
    const timeout = setTimeout(() => {
      worker.terminate();
      reject(new Error('FaceAttribNet mobile browser inference timed out after 90 seconds.'));
    }, 90_000);
    worker.addEventListener('message', event => {
      if (event.data?.requestId !== requestId) return;
      clearTimeout(timeout);
      worker.terminate();
      resolve({
        ...event.data,
        totalWorkerMs: Number((performance.now() - startedAt).toFixed(1)),
        browser: {
          userAgent: navigator.userAgent,
          hardwareConcurrency: navigator.hardwareConcurrency || null,
          deviceMemory: navigator.deviceMemory || null,
          devicePixelRatio: window.devicePixelRatio,
          secureContext: window.isSecureContext,
        },
      });
    });
    worker.addEventListener('error', event => {
      clearTimeout(timeout);
      worker.terminate();
      reject(new Error(event.message || 'FaceAttribNet inference worker failed to load.'));
    });
    const tensorData = new Float32Array(3 * 128 * 128);
    for (let channel = 0; channel < 3; channel += 1) {
      for (let index = 0; index < 128 * 128; index += 1) {
        tensorData[channel * 128 * 128 + index] = ((index + channel * 17) % 256) / 255;
      }
    }
    worker.postMessage({
      type: 'analyze',
      requestId,
      tensorData,
      tensorShape: [1, 3, 128, 128],
    }, [tensorData.buffer]);
  }));

  expect(result.available, result.reason || 'model must load and run in the browser').toBe(true);
  expect(result.calibrated).toBe(false);
  expect(isPhotoAccessoryDeviceConstrained({
    hardwareConcurrency: result.browser.hardwareConcurrency,
    deviceMemory: result.browser.deviceMemory,
  })).toBe(false, 'the browser profile must pass the accessory model resource gate');
  expect(isPhotoSegmentationDeviceConstrained({
    hardwareConcurrency: result.browser.hardwareConcurrency,
    deviceMemory: result.browser.deviceMemory,
  })).toBe(false, 'modern mobile browser profiles must also pass the hair/background segmentation resource gate');
  expect(Object.keys(result.attributes || {}).sort()).toEqual([
    'eyeglasses', 'left_eye_open', 'mask', 'right_eye_open', 'sunglasses',
  ]);
  for (const score of Object.values(result.attributes)) {
    expect(Number.isFinite(score)).toBe(true);
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(1);
  }
  expect(result.modelLoadMs).toBeGreaterThan(0);
  expect(result.inferenceMs).toBeGreaterThan(0);
  expect(result.requestMs).toBeGreaterThan(0);
  expect(result.browser.secureContext).toBe(true);

  testInfo.annotations.push({
    type: 'device-profile',
    description: JSON.stringify({
      browser: result.browser,
      modelLoadMs: result.modelLoadMs,
      inferenceMs: result.inferenceMs,
      requestMs: result.requestMs,
      totalWorkerMs: result.totalWorkerMs,
    }),
  });
  console.log('FaceAttribNet browser device profile:', JSON.stringify({
    project: testInfo.project.name,
    browser: result.browser,
    modelLoadMs: result.modelLoadMs,
    inferenceMs: result.inferenceMs,
    requestMs: result.requestMs,
    totalWorkerMs: result.totalWorkerMs,
  }));
});
